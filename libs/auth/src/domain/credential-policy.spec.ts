import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCKOUT_POLICY,
  PasswordViolation,
  checkPassword,
  isLocked,
  registerFailedAttempt,
  registerSuccessfulAttempt,
  secondsUntilUnlock,
  type LockoutState,
} from './credential-policy';

describe('checkPassword', () => {
  it('accepts a password that satisfies the policy', () => {
    expect(checkPassword('Managua-Trellis-4471').valid).toBe(true);
  });

  it('rejects one that is too short', () => {
    const result = checkPassword('Ab1cdef');
    expect(result.valid).toBe(false);
    expect(result.violations.map((v) => v.code)).toContain(PasswordViolation.TOO_SHORT);
  });

  it('rejects an over-long password, which is a hashing denial-of-service vector', () => {
    const result = checkPassword(`Aa1${'x'.repeat(300)}`);
    expect(result.violations.map((v) => v.code)).toContain(PasswordViolation.TOO_LONG);
  });

  it('enforces composition rules', () => {
    expect(checkPassword('alllowercase123').violations.map((v) => v.code)).toContain(
      PasswordViolation.MISSING_UPPERCASE,
    );
    expect(checkPassword('ALLUPPERCASE123').violations.map((v) => v.code)).toContain(
      PasswordViolation.MISSING_LOWERCASE,
    );
    expect(checkPassword('NoDigitsInHere').violations.map((v) => v.code)).toContain(
      PasswordViolation.MISSING_DIGIT,
    );
  });

  it('rejects a common password even when it satisfies composition rules', () => {
    // Length and character classes are satisfied here; the breach check is what
    // catches it.
    const result = checkPassword('Password1234');
    expect(result.violations.map((v) => v.code)).toContain(PasswordViolation.TOO_COMMON);
  });

  it('rejects a password containing the user’s own details', () => {
    const result = checkPassword('Rodriguez2024x', {
      personalData: ['Rodriguez', 'rodriguez@example.com'],
    });
    expect(result.violations.map((v) => v.code)).toContain(
      PasswordViolation.CONTAINS_PERSONAL_DATA,
    );
  });

  it('is case-insensitive when matching personal data', () => {
    const result = checkPassword('MyRODRIGUEZpass1', { personalData: ['rodriguez'] });
    expect(result.violations.map((v) => v.code)).toContain(
      PasswordViolation.CONTAINS_PERSONAL_DATA,
    );
  });

  it('ignores personal fragments too short to be meaningful', () => {
    // A two-letter surname must not reject every password containing those
    // letters — that would make the rule unusable rather than safe.
    const result = checkPassword('Managua-Trellis-4471', { personalData: ['Ng'] });
    expect(result.valid).toBe(true);
  });

  it('reports every violation at once rather than one at a time', () => {
    // Revealing them one per submission turns a password reset into a guessing
    // game against the policy.
    const result = checkPassword('short');
    expect(result.violations.length).toBeGreaterThan(1);
  });
});

describe('account lockout', () => {
  const now = new Date('2026-08-15T10:00:00Z');
  const fresh: LockoutState = { failedAttempts: 0, lockedUntil: null, priorLockouts: 0 };

  it('does not lock before the threshold', () => {
    let state = fresh;
    for (let i = 0; i < DEFAULT_LOCKOUT_POLICY.maxFailedAttempts - 1; i += 1) {
      state = registerFailedAttempt(state, now);
    }
    expect(isLocked(state, now)).toBe(false);
    expect(state.failedAttempts).toBe(4);
  });

  it('locks on the configured attempt', () => {
    let state = fresh;
    for (let i = 0; i < DEFAULT_LOCKOUT_POLICY.maxFailedAttempts; i += 1) {
      state = registerFailedAttempt(state, now);
    }
    expect(isLocked(state, now)).toBe(true);
    expect(secondsUntilUnlock(state, now)).toBe(15 * 60);
  });

  it('escalates the lockout on repeat offences', () => {
    let state: LockoutState = { failedAttempts: 4, lockedUntil: null, priorLockouts: 1 };
    state = registerFailedAttempt(state, now);
    // Second lockout: 15 minutes doubled.
    expect(secondsUntilUnlock(state, now)).toBe(30 * 60);
  });

  it('caps the lockout so an attacker cannot permanently lock out a real user', () => {
    // Without a cap, repeatedly failing sign-ins against someone else's account
    // is a denial-of-service against them.
    const state: LockoutState = { failedAttempts: 4, lockedUntil: null, priorLockouts: 20 };
    const locked = registerFailedAttempt(state, now);
    expect(secondsUntilUnlock(locked, now)).toBe(
      DEFAULT_LOCKOUT_POLICY.maxLockoutMinutes * 60,
    );
  });

  it('treats an expired lock as unlocked', () => {
    const state: LockoutState = {
      failedAttempts: 0,
      lockedUntil: new Date('2026-08-15T09:59:00Z'),
      priorLockouts: 1,
    };
    expect(isLocked(state, now)).toBe(false);
    expect(secondsUntilUnlock(state, now)).toBe(0);
  });

  it('clears the counters on success', () => {
    const state: LockoutState = { failedAttempts: 3, lockedUntil: null, priorLockouts: 1 };
    const cleared = registerSuccessfulAttempt(state);
    expect(cleared.failedAttempts).toBe(0);
    expect(cleared.lockedUntil).toBeNull();
    // Prior lockouts are retained: escalation must survive a successful sign-in,
    // or an attacker resets the escalation simply by succeeding once.
    expect(cleared.priorLockouts).toBe(1);
  });
});
