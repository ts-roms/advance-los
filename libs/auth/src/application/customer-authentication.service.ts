import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ApiErrorCode } from '@los/shared';
// Customer sessions are read and written directly. There is no repository port
// yet because there is exactly one implementation and one caller; extracting a
// port for a single pair would be ceremony, not design.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';
import type { PasswordHasher, TokenGenerator } from '../domain/ports';
import { PASSWORD_HASHER, TOKEN_GENERATOR } from './staff-authentication.service';

/**
 * Who a borrower is, in the portal.
 *
 * Carries no permissions, and that is the design. A borrower's authority is not
 * a set of grants to be evaluated — it is "your own records and nothing else",
 * which is enforced by deriving the customer id from the session rather than
 * accepting one from the caller. Giving this a `permissions` array would invite
 * exactly the code that treats a customer like a weak member of staff.
 */
export interface CustomerSubject {
  customerId: string;
  customerNumber: string;
  displayName: string;
  email: string;
  kycStatus: string;
}

export interface CustomerSignInResult {
  token: string;
  expiresAt: Date;
  customer: CustomerSubject;
}

/**
 * Portal authentication for borrowers.
 *
 * A separate service and a separate session table from staff. One table with a
 * nullable owner would put a single forgotten predicate between a borrower and
 * staff authority; two make that failure structurally impossible rather than
 * merely unlikely.
 *
 * The timing-safe sign-in is copied deliberately rather than shared: the staff
 * version measurably leaked which addresses existed before it was fixed, and
 * the same oracle over a *customer* directory would leak who banks here.
 */
@Injectable()
export class CustomerAuthenticationService {
  private readonly logger = new Logger(CustomerAuthenticationService.name);
  private dummyHash: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(TOKEN_GENERATOR) private readonly tokens: TokenGenerator,
  ) {}

  async signIn(input: {
    email: string;
    password: string;
    sessionTtlSeconds: number;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<CustomerSignInResult> {
    const customer = await this.prisma.customer.findUnique({
      where: { email: input.email.trim().toLowerCase() },
    });

    // SUSPENDED and CLOSED both lose portal access. Existing loans keep being
    // serviced either way — the account is barred from transacting, not erased.
    const barred = customer?.status === 'SUSPENDED' || customer?.status === 'CLOSED';

    if (!customer || !customer.passwordHash || barred) {
      // The same work and the same answer as a wrong password, so the response
      // time cannot be used to enumerate who holds an account here.
      await this.hasher.verify(await this.getDummyHash(), input.password);
      throw this.invalidCredentials();
    }

    const verified = await this.hasher.verify(customer.passwordHash, input.password);
    if (!verified) {
      throw this.invalidCredentials();
    }

    const token = this.tokens.generate();
    const expiresAt = new Date(Date.now() + input.sessionTtlSeconds * 1000);

    await this.prisma.customerSession.create({
      data: {
        customerId: customer.id,
        tokenHash: this.hashToken(token),
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        expiresAt,
      },
    });

    return {
      token,
      expiresAt,
      customer: this.toSubject(customer),
    };
  }

  async signOut(token: string, reason = 'USER_SIGNED_OUT'): Promise<void> {
    // Revoked rather than deleted: a session that existed is part of the record
    // of who was where, and a deleted row answers no question later.
    await this.prisma.customerSession.updateMany({
      where: { tokenHash: this.hashToken(token), revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }

  async resolveSession(token: string): Promise<{ subject: CustomerSubject; sessionId: string } | null> {
    const session = await this.prisma.customerSession.findUnique({
      where: { tokenHash: this.hashToken(token) },
      include: { customer: true },
    });

    if (!session || session.revokedAt !== null || session.expiresAt <= new Date()) {
      return null;
    }

    if (session.customer.status === 'SUSPENDED' || session.customer.status === 'CLOSED') {
      // Checked on every request, not only at sign-in. Suspending an account
      // has to take effect now, not whenever the session happens to expire.
      return null;
    }

    // Not awaited: last-seen is diagnostic, and a write on every authenticated
    // request would put a round trip in front of every page load.
    void this.prisma.customerSession
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
      .catch((error: unknown) =>
        this.logger.warn(`Could not update lastSeenAt for session ${session.id}: ${String(error)}`),
      );

    return { subject: this.toSubject(session.customer), sessionId: session.id };
  }

  private toSubject(customer: {
    id: string;
    customerNumber: string;
    firstName: string;
    lastName: string;
    email: string;
    kycStatus: string;
  }): CustomerSubject {
    return {
      customerId: customer.id,
      customerNumber: customer.customerNumber,
      displayName: `${customer.firstName} ${customer.lastName}`,
      email: customer.email,
      kycStatus: customer.kycStatus,
    };
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private invalidCredentials(): UnauthorizedException {
    // One message for every failure mode. "No such account" and "wrong
    // password" as separate answers is an enumeration oracle in prose.
    return new UnauthorizedException({
      code: ApiErrorCode.INVALID_CREDENTIALS,
      message: 'Those sign-in details are not correct.',
    });
  }

  private async getDummyHash(): Promise<string> {
    this.dummyHash ??= await this.hasher.hash('not-a-real-password');
    return this.dummyHash;
  }
}
