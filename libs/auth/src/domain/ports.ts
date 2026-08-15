/**
 * Ports — the interfaces the authentication use cases depend on.
 *
 * Everything here is an interface, deliberately. The domain layer states what it
 * needs (hash a password, store a one-time code, persist a session) without
 * naming argon2, Redis or Prisma. The implementations live in
 * `../infrastructure/`, and the lint rules in eslint.config.mjs prevent this
 * folder from importing them.
 *
 * The practical payoff is that the sign-in logic — which is where lockout,
 * enumeration resistance and MFA sequencing live — is testable with fakes, in
 * milliseconds, without a container.
 */

export interface PasswordHasher {
  hash(plaintext: string): Promise<string>;
  /** Must be constant-time with respect to the plaintext. */
  verify(hash: string, plaintext: string): Promise<boolean>;
  /**
   * Whether a stored hash was produced with parameters weaker than current
   * policy, so it can be transparently upgraded on next successful sign-in.
   */
  needsRehash(hash: string): boolean;
}

export interface TokenGenerator {
  /** A cryptographically random, URL-safe opaque token. */
  generate(byteLength?: number): string;
  /** SHA-256, hex-encoded. What gets stored in place of the token. */
  fingerprint(token: string): string;
  /** Length-independent, constant-time equality. */
  timingSafeEqual(a: string, b: string): boolean;
}

export interface OtpRecord {
  codeHash: string;
  attemptsRemaining: number;
  expiresAt: Date;
  /** Where the code was sent, so a mismatched destination cannot be verified. */
  destination: string;
}

export interface OtpStore {
  put(key: string, record: OtpRecord, ttlSeconds: number): Promise<void>;
  get(key: string): Promise<OtpRecord | null>;
  /** Atomically decrement remaining attempts; returns what is left. */
  consumeAttempt(key: string): Promise<number>;
  delete(key: string): Promise<void>;
  /** Seconds until another code may be requested; 0 when allowed now. */
  secondsUntilResendAllowed(key: string): Promise<number>;
  markSent(key: string, cooldownSeconds: number): Promise<void>;
}

export interface SessionRecord {
  id: string;
  subjectId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  mfaSatisfiedAt: Date | null;
}

export interface SessionRepository {
  create(input: {
    subjectId: string;
    tokenHash: string;
    expiresAt: Date;
    ipAddress?: string | null;
    userAgent?: string | null;
    deviceId?: string | null;
    mfaSatisfiedAt?: Date | null;
  }): Promise<SessionRecord>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  touch(sessionId: string, at: Date): Promise<void>;
  revoke(sessionId: string, reason: string, at: Date): Promise<void>;
  revokeAllForSubject(subjectId: string, reason: string, at: Date): Promise<number>;
}

/** Wall-clock time, injected so expiry and lockout logic is testable. */
export interface Clock {
  now(): Date;
}

export const SystemClock: Clock = {
  now: () => new Date(),
};
