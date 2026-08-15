import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ApiErrorCode } from '@los/shared';
import { resolvePermissions, ROLE_DEFINITIONS, type AuthSubject, type RoleCode } from '@los/permissions';
import {
  DEFAULT_LOCKOUT_POLICY,
  isLocked,
  registerFailedAttempt,
  registerSuccessfulAttempt,
  secondsUntilUnlock,
  type LockoutState,
} from '../domain/credential-policy';
import {
  SystemClock,
  type Clock,
  type PasswordHasher,
  type SessionRepository,
  type TokenGenerator,
} from '../domain/ports';

export const STAFF_DIRECTORY = Symbol('StaffDirectory');
export const PASSWORD_HASHER = Symbol('PasswordHasher');
export const TOKEN_GENERATOR = Symbol('TokenGenerator');
export const SESSION_REPOSITORY = Symbol('SessionRepository');
export const CLOCK = Symbol('Clock');

export interface StaffCredentialRecord {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  passwordHash: string | null;
  branchId: string | null;
  roleCodes: RoleCode[];
  failedLoginCount: number;
  lockedUntil: Date | null;
}

export interface StaffDirectory {
  findByEmail(email: string): Promise<StaffCredentialRecord | null>;
  /** Used when resolving a session, whose subject is a staff id, not an email. */
  findById(staffId: string): Promise<StaffCredentialRecord | null>;
  recordFailedAttempt(staffId: string, state: LockoutState): Promise<void>;
  recordSuccessfulLogin(staffId: string, at: Date): Promise<void>;
  updatePasswordHash(staffId: string, hash: string): Promise<void>;
}

export interface SignInResult {
  token: string;
  expiresAt: Date;
  subject: AuthSubject;
  displayName: string;
}

/**
 * Staff sign-in.
 *
 * Three properties this implementation is built around, each of which is a
 * common way to get authentication wrong:
 *
 * **User enumeration.** An unknown email and a wrong password must be
 * indistinguishable — in the response *and* in the time taken. A short-circuit
 * return for "no such user" leaks the staff directory through a timing channel,
 * so a dummy verification runs in that case to keep the work comparable.
 *
 * **Lockout applies before verification.** Checking the password first and the
 * lock afterwards lets an attacker keep testing passwords against a locked
 * account and learn from the timing whether each guess was right.
 *
 * **The token is returned once and never stored.** Only its SHA-256 fingerprint
 * is persisted, so a read-only leak of the session table does not hand over live
 * sessions.
 */
@Injectable()
export class StaffAuthenticationService {
  private readonly logger = new Logger(StaffAuthenticationService.name);

  /**
   * A valid argon2id hash of a value nobody knows.
   *
   * Verified against when the account does not exist, purely so the failure path
   * costs the same as the success path.
   */
  private dummyHash: string | null = null;

  constructor(
    @Inject(STAFF_DIRECTORY) private readonly directory: StaffDirectory,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(TOKEN_GENERATOR) private readonly tokens: TokenGenerator,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock = SystemClock,
  ) {}

  async signIn(input: {
    email: string;
    password: string;
    sessionTtlSeconds: number;
    ipAddress?: string | null;
    userAgent?: string | null;
    deviceId?: string | null;
  }): Promise<SignInResult> {
    const now = this.clock.now();
    const staff = await this.directory.findByEmail(input.email.trim().toLowerCase());

    if (!staff || !staff.passwordHash || staff.status !== 'ACTIVE') {
      // Same work, same answer as a wrong password.
      await this.hasher.verify(await this.getDummyHash(), input.password);
      throw this.invalidCredentials();
    }

    const lockout: LockoutState = {
      failedAttempts: staff.failedLoginCount,
      lockedUntil: staff.lockedUntil,
      priorLockouts: 0,
    };

    // Before verification, deliberately.
    if (isLocked(lockout, now)) {
      throw new UnauthorizedException({
        code: ApiErrorCode.ACCOUNT_LOCKED,
        message: `This account is temporarily locked. Try again in ${Math.ceil(
          secondsUntilUnlock(lockout, now) / 60,
        )} minute(s).`,
      });
    }

    const verified = await this.hasher.verify(staff.passwordHash, input.password);

    if (!verified) {
      const next = registerFailedAttempt(lockout, now, DEFAULT_LOCKOUT_POLICY);

      // Deliberately not awaited.
      //
      // Awaiting this write puts a database round trip on the failure path for a
      // *known* account that the unknown-account path does not perform, and that
      // difference is measurable: it made a wrong password against a real address
      // take roughly 2.5x as long as one against an address that does not exist,
      // which is a usable account-enumeration oracle.
      //
      // The counter still increments; it simply does not gate the response. The
      // trade is that an attempt could be lost if the process dies in the
      // microseconds before the write lands — an acceptable price for closing a
      // channel that leaks the staff directory.
      void this.directory
        .recordFailedAttempt(staff.id, next)
        .catch((error: unknown) =>
          this.logger.error(`Could not record failed sign-in for ${staff.id}: ${String(error)}`),
        );

      throw this.invalidCredentials();
    }

    // Transparently upgrade a hash produced under weaker parameters. The user
    // never notices; the stored hash gets stronger on its own.
    if (this.hasher.needsRehash(staff.passwordHash)) {
      try {
        await this.directory.updatePasswordHash(staff.id, await this.hasher.hash(input.password));
      } catch (error) {
        // A failed upgrade must not fail the sign-in.
        this.logger.warn(`Could not upgrade password hash for ${staff.id}: ${String(error)}`);
      }
    }

    await this.directory.recordSuccessfulLogin(staff.id, now);
    void registerSuccessfulAttempt(lockout);

    const token = this.tokens.generate();
    const expiresAt = new Date(now.getTime() + input.sessionTtlSeconds * 1000);

    await this.sessions.create({
      subjectId: staff.id,
      tokenHash: this.tokens.fingerprint(token),
      expiresAt,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      deviceId: input.deviceId ?? null,
    });

    return {
      token,
      expiresAt,
      displayName: `${staff.firstName} ${staff.lastName}`,
      subject: {
        staffId: staff.id,
        roleCodes: staff.roleCodes,
        // Flattened once, at sign-in, so authorisation checks on every
        // subsequent request are an array lookup rather than a join.
        permissions: resolvePermissions(staff.roleCodes, ROLE_DEFINITIONS),
        branchId: staff.branchId,
      },
    };
  }

  async signOut(token: string, reason = 'USER_SIGNED_OUT'): Promise<void> {
    const session = await this.sessions.findByTokenHash(this.tokens.fingerprint(token));
    if (session) {
      await this.sessions.revoke(session.id, reason, this.clock.now());
    }
  }

  /**
   * Resolves a bearer token to an authenticated subject.
   *
   * Returns null rather than throwing for every rejection — expired, revoked,
   * unknown — because the caller (a guard) turns all of them into the same 401,
   * and distinguishing them to the client would leak whether a token was ever
   * valid.
   */
  async resolveSession(token: string): Promise<{ subject: AuthSubject; sessionId: string } | null> {
    const now = this.clock.now();
    const session = await this.sessions.findByTokenHash(this.tokens.fingerprint(token));

    if (!session || session.revokedAt !== null || session.expiresAt.getTime() <= now.getTime()) {
      return null;
    }

    const staff = await this.directory.findById(session.subjectId);
    // A staff member suspended since sign-in loses access immediately, rather
    // than when their session happens to expire.
    if (!staff || staff.status !== 'ACTIVE') {
      return null;
    }

    await this.sessions.touch(session.id, now);

    return {
      sessionId: session.id,
      subject: {
        staffId: staff.id,
        roleCodes: staff.roleCodes,
        // Re-resolved per request, not read from the session: a role revoked
        // this morning must take effect now, not when the session expires.
        permissions: resolvePermissions(staff.roleCodes, ROLE_DEFINITIONS),
        branchId: staff.branchId,
      },
    };
  }

  private invalidCredentials(): UnauthorizedException {
    return new UnauthorizedException({
      code: ApiErrorCode.INVALID_CREDENTIALS,
      // Deliberately does not say which half was wrong.
      message: 'Email address or password is incorrect.',
    });
  }

  private async getDummyHash(): Promise<string> {
    this.dummyHash ??= await this.hasher.hash('a-value-nobody-knows-or-can-guess');
    return this.dummyHash;
  }
}
