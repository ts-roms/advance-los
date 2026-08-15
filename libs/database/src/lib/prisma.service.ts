import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/client';

export interface PrismaServiceOptions {
  connectionString: string;
  /** Emits every statement at debug level. Never enable outside development. */
  logQueries?: boolean;
}

/**
 * The Prisma client, wired for NestJS.
 *
 * Prisma 7 requires a driver adapter — the connection string now lives here
 * rather than in schema.prisma, and `pg` does the actual talking to PostgreSQL.
 *
 * This is the only place in the platform that opens a database connection.
 * Bounded contexts depend on repository *interfaces* declared in their own
 * domain layer; the implementations that use this client live in their
 * infrastructure layer. The lint rules in eslint.config.mjs enforce that
 * direction, so no domain or application code can reach a query builder.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(options: PrismaServiceOptions) {
    super({
      adapter: new PrismaPg({ connectionString: options.connectionString }),
      log: options.logQueries
        ? [
            { emit: 'event', level: 'query' },
            { emit: 'stdout', level: 'warn' },
            { emit: 'stdout', level: 'error' },
          ]
        : [
            { emit: 'stdout', level: 'warn' },
            { emit: 'stdout', level: 'error' },
          ],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Database connection established');
  }

  async onModuleDestroy(): Promise<void> {
    // Without this, a rolling deploy leaves connections held until PostgreSQL
    // times them out, and a few restarts in quick succession can exhaust
    // max_connections while the new pods are still starting.
    await this.$disconnect();
    this.logger.log('Database connection closed');
  }

  /**
   * Runs `work` inside a transaction.
   *
   * The signature exists mainly to make the default explicit at every call site:
   * writes that must be atomic with a domain event going to the outbox have to
   * share this transaction, or the outbox guarantee is worthless.
   *
   * `isolationLevel` defaults to PostgreSQL's `ReadCommitted`. Anything that
   * reads a balance and then writes based on it — payment allocation, approval
   * counting — should ask for `Serializable` and be prepared to retry.
   */
  async transaction<T>(
    work: (tx: PrismaTransactionClient) => Promise<T>,
    options?: { isolationLevel?: 'ReadCommitted' | 'RepeatableRead' | 'Serializable'; timeoutMs?: number },
  ): Promise<T> {
    return this.$transaction(work, {
      isolationLevel: options?.isolationLevel,
      timeout: options?.timeoutMs ?? 10_000,
    });
  }
}

/**
 * The client shape available inside a transaction.
 *
 * Repositories accept this rather than `PrismaService`, so a caller can compose
 * several repository calls into one transaction. A repository that reaches for
 * the singleton instead would silently escape the caller's transaction — writes
 * would commit independently, and a rollback would leave them behind.
 */
export type PrismaTransactionClient = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>;
