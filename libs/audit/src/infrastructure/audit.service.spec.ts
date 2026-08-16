import { changedFields, redact } from './audit.service';

/**
 * The two pure functions behind every audit entry.
 *
 * Redaction is a security control rather than a formatting nicety: `audit_log`
 * is append-only by database trigger, so a secret written here cannot be removed
 * afterwards by anyone. These tests exist so that property is checked rather
 * than assumed.
 */
describe('redact', () => {
  it('replaces a sensitive value but keeps the key', () => {
    // The key must survive: "the password hash changed" is exactly the fact an
    // account-takeover investigation is looking for.
    expect(redact({ email: 'a@b.test', passwordHash: '$argon2id$abc' })).toEqual({
      email: 'a@b.test',
      passwordHash: '[redacted]',
    });
  });

  it('matches the key regardless of case', () => {
    expect(redact({ MFASecretCiphertext: 'xyz' })).toEqual({
      MFASecretCiphertext: '[redacted]',
    });
  });

  it('reaches nested objects and arrays', () => {
    expect(
      redact({
        staff: [{ name: 'Amara', tokenHash: 'deadbeef' }],
        nested: { deep: { secret: 'hunter2' } },
      }),
    ).toEqual({
      staff: [{ name: 'Amara', tokenHash: '[redacted]' }],
      nested: { deep: { secret: '[redacted]' } },
    });
  });

  it('renders a Date as an ISO string rather than walking it', () => {
    // Walked as a plain object a Date has no own enumerable keys and would be
    // stored as `{}` — a silently empty audit field.
    expect(redact({ at: new Date('2026-08-16T00:00:00.000Z') })).toEqual({
      at: '2026-08-16T00:00:00.000Z',
    });
  });

  it('stringifies a bigint instead of losing precision', () => {
    expect(redact({ sequence: 9007199254740993n })).toEqual({ sequence: '9007199254740993' });
  });

  it('normalises undefined to null', () => {
    expect(redact(undefined)).toBeNull();
  });
});

describe('changedFields', () => {
  it('lists only the keys whose values differ', () => {
    expect(
      changedFields(
        { name: 'Head Office', isActive: true, city: 'Manila' },
        { name: 'Head Office', isActive: false, city: 'Manila' },
      ),
    ).toEqual(['isActive']);
  });

  it('compares nested values structurally, not by reference', () => {
    // Two structurally equal objects are different references. Comparing by
    // identity would report every nested field as changed on every write.
    expect(changedFields({ scope: { branch: 'HO' } }, { scope: { branch: 'HO' } })).toEqual([]);
    expect(changedFields({ scope: { branch: 'HO' } }, { scope: { branch: 'MKT-01' } })).toEqual([
      'scope',
    ]);
  });

  it('reports a key added on one side only', () => {
    expect(changedFields({ a: 1 }, { a: 1, b: 2 })).toEqual(['b']);
    expect(changedFields({ a: 1, b: 2 }, { a: 1 })).toEqual(['b']);
  });

  it('returns nothing when either side is not an object', () => {
    // A creation has no before state, and there is nothing to diff against.
    expect(changedFields(null, { a: 1 })).toEqual([]);
    expect(changedFields({ a: 1 }, null)).toEqual([]);
  });

  it('sorts, so two entries for the same change read identically', () => {
    expect(changedFields({ z: 1, a: 1 }, { z: 2, a: 2 })).toEqual(['a', 'z']);
  });
});
