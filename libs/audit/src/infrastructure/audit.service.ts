import { Injectable, Logger } from '@nestjs/common';
import { PrismaService, type PrismaTransactionClient } from '@los/database';

/**
 * Field names never copied into an audit entry.
 *
 * `audit_log` is append-only and readable by anyone holding `audit.read`, which
 * makes it the worst possible place for a secret: a credential written here
 * cannot be deleted, by anyone, ever — that is the guarantee ADR-0005 buys, and
 * it cuts both ways. A password hash captured in a `beforeState` would outlive
 * every rotation of the password it belongs to.
 *
 * Matched case-insensitively against the leaf key name, so a nested
 * `credentials.passwordHash` is caught as readily as a top-level one.
 */
const REDACTED_KEYS: readonly string[] = [
  'password',
  'passwordhash',
  'mfasecret',
  'mfasecretciphertext',
  'tokenhash',
  'token',
  'secret',
  'apikey',
  'accountnumber',
  'bankaccountnumber',
  'governmentid',
  'idnumber',
  'ciphertext',
];

const REDACTED = '[redacted]';

/** Who performed the act. */
export interface AuditActor {
  /** STAFF | CUSTOMER | SYSTEM */
  type: string;
  id?: string | null;
  /**
   * Captured at the time rather than joined at read time. Staff leave and rows
   * get anonymised; an audit entry that needs a live join to say who acted is
   * an audit entry that eventually says nobody did.
   */
  name?: string | null;
  role?: string | null;
}

export interface AuditEntry {
  /** Dotted, past tense: `staff_user.created`, `admin_change.approved`. */
  action: string;
  entityType: string;
  entityId: string;
  actor: AuditActor;

  /** Null for a creation. */
  before?: unknown;
  /** Null for a deletion. */
  after?: unknown;

  /** Mandatory for overrides, waivers and manual status changes. */
  reason?: string | null;

  channel?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  sessionId?: string | null;
  correlationId?: string | null;
  onBehalfOfCustomerId?: string | null;
}

export interface AuditSearchFilters {
  entityType?: string;
  entityId?: string;
  actorId?: string;
  action?: string;
  /** Inclusive lower bound on `occurredAt`. */
  from?: Date;
  /** Exclusive upper bound on `occurredAt`. */
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  actorType: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  channel: string | null;
  ipAddress: string | null;
  reason: string | null;
  changedFields: string[];
  beforeState: unknown;
  afterState: unknown;
  correlationId: string | null;
  occurredAt: string;
}

/**
 * Writes and reads the audit trail.
 *
 * Two things about the write path are deliberate:
 *
 * - **It takes an optional transaction client.** An audit entry that commits
 *   separately from the change it describes is not an audit entry — a rollback
 *   between the two leaves a record of something that never happened, and a
 *   crash between them leaves a change nobody can account for. Callers that are
 *   already inside a transaction pass it in, and the two commit or fail
 *   together.
 * - **It does not swallow failures.** Tempting, because nobody wants an audit
 *   problem to fail a customer's request. But the whole value of this table is
 *   that its absence means the thing did not happen; a best-effort write turns
 *   it into a table that is *usually* complete, which is not something anyone
 *   can testify to.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Appends one entry.
   *
   * Pass `client` when already inside a transaction; omit it for a standalone
   * record such as a sign-in.
   */
  async record(entry: AuditEntry, client?: PrismaTransactionClient): Promise<void> {
    const before = redact(entry.before);
    const after = redact(entry.after);

    const db = client ?? this.prisma;

    await db.auditLog.create({
      data: {
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        actorType: entry.actor.type,
        actorId: entry.actor.id ?? null,
        actorName: entry.actor.name ?? null,
        actorRole: entry.actor.role ?? null,
        onBehalfOfCustomerId: entry.onBehalfOfCustomerId ?? null,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent ?? null,
        channel: entry.channel ?? null,
        sessionId: entry.sessionId ?? null,
        // Prisma's Json column rejects `undefined` differently from `null`;
        // normalising here keeps every caller from having to know that.
        beforeState: (before ?? null) as never,
        afterState: (after ?? null) as never,
        changedFields: changedFields(before, after),
        reason: entry.reason ?? null,
        correlationId: entry.correlationId ?? null,
      },
    });
  }

  /**
   * Reads the trail, newest first.
   *
   * Every filter narrows an index declared on the table — `entityType/entityId`,
   * `actorId`, `action`, each paired with `occurredAt`. An unfiltered read is
   * still bounded by the page size, because "show me everything" against a table
   * that only ever grows is a request that gets slower every day it is left in.
   */
  async search(filters: AuditSearchFilters = {}): Promise<{
    items: AuditRow[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

    const occurredAt =
      filters.from || filters.to
        ? { gte: filters.from, lt: filters.to }
        : undefined;

    const where = {
      entityType: filters.entityType,
      entityId: filters.entityId,
      actorId: filters.actorId,
      action: filters.action,
      occurredAt,
    };

    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        actorType: row.actorType,
        actorId: row.actorId,
        actorName: row.actorName,
        actorRole: row.actorRole,
        channel: row.channel,
        ipAddress: row.ipAddress,
        reason: row.reason,
        changedFields: row.changedFields,
        beforeState: row.beforeState ?? null,
        afterState: row.afterState ?? null,
        correlationId: row.correlationId,
        occurredAt: row.occurredAt.toISOString(),
      })),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /** The distinct actions present, for populating a filter without a guess. */
  async distinctActions(): Promise<string[]> {
    const rows = await this.prisma.auditLog.findMany({
      distinct: ['action'],
      select: { action: true },
      orderBy: { action: 'asc' },
      take: 200,
    });
    return rows.map((row) => row.action);
  }
}

/**
 * Recursively replaces the value of any sensitive key.
 *
 * Structure is preserved rather than dropped: `changedFields` should still be
 * able to report that a password hash changed, because *that* is exactly the
 * event somebody investigating an account takeover is looking for. What must not
 * survive is the value.
 */
export function redact(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value ?? null;
  }

  if (Array.isArray(value)) {
    return value.map(redact);
  }

  if (typeof value === 'object') {
    // Dates would otherwise be walked as objects with no own enumerable keys
    // and come back as `{}`.
    if (value instanceof Date) {
      return value.toISOString();
    }

    const result: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      result[key] = REDACTED_KEYS.includes(key.toLowerCase()) ? REDACTED : redact(nested);
    }
    return result;
  }

  // Prisma Decimal and similar wrappers stringify to their exact value; a
  // Number() conversion here would be the one place money loses precision.
  if (typeof value === 'bigint') {
    return value.toString();
  }

  return value;
}

/**
 * Top-level keys whose values differ.
 *
 * Shallow on purpose. This drives a UI hint — "these fields moved" — and a deep
 * path list of `roles.2.permissions.7` helps nobody reading a queue. The full
 * before and after are stored either way for anyone who needs the detail.
 */
export function changedFields(before: unknown, after: unknown): string[] {
  if (!isRecord(before) || !isRecord(after)) {
    return [];
  }

  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];

  for (const key of keys) {
    // Compared by serialisation rather than by reference: these are plain JSON
    // values by the time they arrive, and `{a:1} !== {a:1}` would report every
    // nested object as changed on every write.
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changed.push(key);
    }
  }

  return changed.sort();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
