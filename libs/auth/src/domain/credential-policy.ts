/**
 * Password and account-lockout policy.
 *
 * Pure functions over plain data, so every rule below is directly testable.
 */

export interface PasswordPolicy {
  minLength: number;
  maxLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireDigit: boolean;
  requireSymbol: boolean;
}

/**
 * Default policy.
 *
 * Length is the dominant factor in password strength, so the minimum is 12
 * rather than the more common 8. A maximum exists at all only as a
 * denial-of-service guard: argon2id's cost is driven by its parameters, but
 * accepting a 10 MB "password" still means hashing 10 MB.
 *
 * Composition rules (upper/lower/digit/symbol) are included because they remain
 * an audit expectation in regulated lending, not because they add much real
 * strength — they push users toward `Password1!` far more often than toward
 * genuine entropy. The breach check below is the rule that actually matters.
 */
export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 12,
  maxLength: 256,
  requireUppercase: true,
  requireLowercase: true,
  requireDigit: true,
  requireSymbol: false,
};

export const PasswordViolation = {
  TOO_SHORT: 'TOO_SHORT',
  TOO_LONG: 'TOO_LONG',
  MISSING_UPPERCASE: 'MISSING_UPPERCASE',
  MISSING_LOWERCASE: 'MISSING_LOWERCASE',
  MISSING_DIGIT: 'MISSING_DIGIT',
  MISSING_SYMBOL: 'MISSING_SYMBOL',
  CONTAINS_PERSONAL_DATA: 'CONTAINS_PERSONAL_DATA',
  TOO_COMMON: 'TOO_COMMON',
} as const;
export type PasswordViolation = (typeof PasswordViolation)[keyof typeof PasswordViolation];

const VIOLATION_MESSAGES: Record<PasswordViolation, string> = {
  TOO_SHORT: 'Use at least 12 characters.',
  TOO_LONG: 'Use no more than 256 characters.',
  MISSING_UPPERCASE: 'Include at least one uppercase letter.',
  MISSING_LOWERCASE: 'Include at least one lowercase letter.',
  MISSING_DIGIT: 'Include at least one number.',
  MISSING_SYMBOL: 'Include at least one symbol.',
  CONTAINS_PERSONAL_DATA: 'Do not use your name, email address or date of birth.',
  TOO_COMMON: 'This password is too common. Choose something less predictable.',
};

/**
 * Passwords rejected regardless of whether they satisfy the composition rules.
 *
 * A deployment should replace this with a check against a real breach corpus
 * (a k-anonymity range query against Have I Been Pwned, or a local Bloom
 * filter). This list is a floor, not a substitute — it exists so the check is
 * wired in from day one rather than left as a TODO that never happens.
 */
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', 'password1234',
  'qwertyuiop', 'qwerty123456', '123456789012', '1234567890',
  'letmein12345', 'iloveyou1234', 'administrator', 'welcome12345',
  'passw0rd1234', 'abc123456789', 'monkey123456', 'changeme1234',
]);

export interface PasswordCheckResult {
  valid: boolean;
  violations: { code: PasswordViolation; message: string }[];
}

/**
 * Validates a candidate password.
 *
 * `personalData` should carry the subject's name, email local-part and date of
 * birth. A password containing the user's own name is trivially guessable by
 * anyone targeting them specifically, which in a lending context is exactly the
 * threat — an insider or an acquaintance, not an anonymous bot.
 */
export function checkPassword(
  candidate: string,
  options: { policy?: PasswordPolicy; personalData?: readonly string[] } = {},
): PasswordCheckResult {
  const policy = options.policy ?? DEFAULT_PASSWORD_POLICY;
  const violations: PasswordViolation[] = [];

  if (candidate.length < policy.minLength) violations.push(PasswordViolation.TOO_SHORT);
  if (candidate.length > policy.maxLength) violations.push(PasswordViolation.TOO_LONG);
  if (policy.requireUppercase && !/[A-Z]/.test(candidate)) {
    violations.push(PasswordViolation.MISSING_UPPERCASE);
  }
  if (policy.requireLowercase && !/[a-z]/.test(candidate)) {
    violations.push(PasswordViolation.MISSING_LOWERCASE);
  }
  if (policy.requireDigit && !/[0-9]/.test(candidate)) {
    violations.push(PasswordViolation.MISSING_DIGIT);
  }
  if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(candidate)) {
    violations.push(PasswordViolation.MISSING_SYMBOL);
  }

  const normalised = candidate.toLowerCase();

  if (COMMON_PASSWORDS.has(normalised)) {
    violations.push(PasswordViolation.TOO_COMMON);
  }

  for (const fragment of options.personalData ?? []) {
    const trimmed = fragment?.trim().toLowerCase();
    // Fragments shorter than four characters produce false positives — a
    // surname like "Ng" would reject any password containing those letters.
    if (trimmed && trimmed.length >= 4 && normalised.includes(trimmed)) {
      violations.push(PasswordViolation.CONTAINS_PERSONAL_DATA);
      break;
    }
  }

  return {
    valid: violations.length === 0,
    violations: violations.map((code) => ({ code, message: VIOLATION_MESSAGES[code] })),
  };
}

// -----------------------------------------------------------------------------
// Lockout
// -----------------------------------------------------------------------------

export interface LockoutPolicy {
  maxFailedAttempts: number;
  lockoutMinutes: number;
  /** Each lockout beyond the first multiplies the duration. */
  escalationFactor: number;
  maxLockoutMinutes: number;
}

export const DEFAULT_LOCKOUT_POLICY: LockoutPolicy = {
  maxFailedAttempts: 5,
  lockoutMinutes: 15,
  escalationFactor: 2,
  maxLockoutMinutes: 240,
};

export interface LockoutState {
  failedAttempts: number;
  lockedUntil: Date | null;
  /** How many times this account has previously been locked. */
  priorLockouts: number;
}

export function isLocked(state: LockoutState, now: Date): boolean {
  return state.lockedUntil !== null && state.lockedUntil.getTime() > now.getTime();
}

export function secondsUntilUnlock(state: LockoutState, now: Date): number {
  if (!isLocked(state, now)) return 0;
  const remaining = (state.lockedUntil as Date).getTime() - now.getTime();
  return Math.ceil(remaining / 1000);
}

/**
 * Applies a failed sign-in attempt.
 *
 * Lockout duration escalates with each repeat, capped so an attacker cannot
 * lock a legitimate user out permanently by deliberately failing sign-ins
 * against their account. That denial-of-service is a real consequence of naive
 * lockout, and the cap is the mitigation.
 */
export function registerFailedAttempt(
  state: LockoutState,
  now: Date,
  policy: LockoutPolicy = DEFAULT_LOCKOUT_POLICY,
): LockoutState {
  const failedAttempts = state.failedAttempts + 1;

  if (failedAttempts < policy.maxFailedAttempts) {
    return { ...state, failedAttempts };
  }

  const escalated =
    policy.lockoutMinutes * Math.pow(policy.escalationFactor, state.priorLockouts);
  const minutes = Math.min(escalated, policy.maxLockoutMinutes);

  return {
    failedAttempts: 0,
    lockedUntil: new Date(now.getTime() + minutes * 60_000),
    priorLockouts: state.priorLockouts + 1,
  };
}

/** Clears the counters after a successful sign-in. */
export function registerSuccessfulAttempt(state: LockoutState): LockoutState {
  return { ...state, failedAttempts: 0, lockedUntil: null };
}
