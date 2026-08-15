import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import {
  CurrencyMismatchError,
  MoneyError,
  Money,
  RoundingMode,
  maxMoney,
  minMoney,
  sumMoney,
} from './money';

describe('Money construction', () => {
  it('accepts a decimal string and preserves it exactly at storage scale', () => {
    expect(Money.of('1234.56', 'PHP').toString()).toBe('1234.5600');
  });

  it('accepts an integer number', () => {
    expect(Money.of(1000, 'PHP').toString()).toBe('1000.0000');
  });

  it('accepts a Decimal', () => {
    expect(Money.of(new Decimal('99.995'), 'PHP').toString()).toBe('99.9950');
  });

  it('rejects a fractional number literal, which has already lost exactness', () => {
    // The point of this rule: by the time 19.99 reaches Money it is really
    // 19.989999999999998436805981327779591083526611328125. Money cannot recover
    // the intended value, so it refuses to pretend otherwise.
    expect(() => Money.of(19.99, 'PHP')).toThrow(MoneyError);
    expect(() => Money.of(19.99, 'PHP')).toThrow(/string/i);
  });

  it('rejects non-finite amounts', () => {
    expect(() => Money.of(Number.POSITIVE_INFINITY, 'PHP')).toThrow(MoneyError);
    expect(() => Money.of(Number.NaN, 'PHP')).toThrow(MoneyError);
  });

  it('rejects an unsupported currency', () => {
    expect(() => Money.of('100', 'XYZ' as never)).toThrow(MoneyError);
  });

  it('builds from minor units according to the currency', () => {
    expect(Money.fromMinorUnits(12345, 'PHP').toString()).toBe('123.4500');
    // JPY has no minor unit, so 12345 yen is 12345, not 123.45.
    expect(Money.fromMinorUnits(12345, 'JPY').toString()).toBe('12345.0000');
  });
});

describe('Money arithmetic', () => {
  it('does not exhibit binary floating point error', () => {
    // The canonical demonstration: 0.1 + 0.2 !== 0.3 in IEEE-754.
    expect(0.1 + 0.2).not.toBe(0.3);

    const result = Money.of('0.1', 'PHP').plus(Money.of('0.2', 'PHP'));
    expect(result.equals(Money.of('0.3', 'PHP'))).toBe(true);
    expect(result.toString()).toBe('0.3000');
  });

  it('adds and subtracts exactly', () => {
    const a = Money.of('1000.55', 'PHP');
    const b = Money.of('2000.45', 'PHP');
    expect(a.plus(b).toString()).toBe('3001.0000');
    expect(b.minus(a).toString()).toBe('999.9000');
  });

  it('refuses to combine different currencies', () => {
    const php = Money.of('100', 'PHP');
    const usd = Money.of('100', 'USD');
    expect(() => php.plus(usd)).toThrow(CurrencyMismatchError);
    expect(() => php.minus(usd)).toThrow(CurrencyMismatchError);
    expect(() => php.compare(usd)).toThrow(CurrencyMismatchError);
  });

  it('reports inequality across currencies rather than throwing', () => {
    // equals() is a total predicate — asking "are these the same amount of
    // money?" across currencies has a sensible answer: no.
    expect(Money.of('100', 'PHP').equals(Money.of('100', 'USD'))).toBe(false);
  });

  it('multiplies without rounding to the currency minor unit', () => {
    // Monthly interest at 18% p.a. on 10,000.55. The exact product is
    // 150.00825 — five decimal places, so it is reduced to the 4dp storage
    // scale. The tail is exactly half, and storage rounding is HALF_EVEN, so it
    // settles on the even digit: 150.0082 rather than 150.0083.
    //
    // The value of keeping four places rather than two is what this asserts:
    // 150.0082 carries forward into the next accrual period, where rounding to
    // 150.01 immediately would compound an error across the schedule.
    const balance = Money.of('10000.55', 'PHP');
    const monthlyRate = new Decimal('0.18').dividedBy(12);
    expect(balance.times(monthlyRate).toString()).toBe('150.0082');

    // Only at the point of posting is it reduced to payable centavos.
    expect(
      balance.times(monthlyRate).roundToCurrency(RoundingMode.HALF_UP).toString(),
    ).toBe('150.0100');
  });

  it('rejects division by zero', () => {
    expect(() => Money.of('100', 'PHP').dividedBy(0)).toThrow(MoneyError);
  });

  it('is immutable', () => {
    const original = Money.of('100', 'PHP');
    original.plus(Money.of('50', 'PHP'));
    expect(original.toString()).toBe('100.0000');
  });
});

describe('Money.allocate', () => {
  it('splits without losing a minor unit', () => {
    // 100.00 / 3 is the classic case: 33.33 x 3 = 99.99 loses a centavo.
    const parts = Money.of('100', 'PHP').allocate([1, 1, 1]);
    expect(parts.map((p) => p.toString())).toEqual(['33.3400', '33.3300', '33.3300']);
    expect(sumMoney(parts, 'PHP').equals(Money.of('100', 'PHP'))).toBe(true);
  });

  it('preserves the total for any weighting', () => {
    const total = Money.of('1000.01', 'PHP');
    const parts = total.allocate([3, 5, 2]);
    expect(sumMoney(parts, 'PHP').equals(total)).toBe(true);
  });

  it('allocates nothing to a zero weight and still preserves the total', () => {
    const total = Money.of('100', 'PHP');
    const parts = total.allocate([1, 0, 1]);
    expect(parts[1]?.isZero()).toBe(true);
    expect(sumMoney(parts, 'PHP').equals(total)).toBe(true);
  });

  it('preserves the total for negative amounts', () => {
    // Reversals and refunds allocate negative amounts; the remainder must be
    // distributed in the correct direction.
    const total = Money.of('-100', 'PHP');
    const parts = total.allocate([1, 1, 1]);
    expect(sumMoney(parts, 'PHP').equals(total)).toBe(true);
  });

  it('respects a zero-decimal currency', () => {
    const parts = Money.of('100', 'JPY').allocate([1, 1, 1]);
    expect(parts.map((p) => p.toString())).toEqual(['34.0000', '33.0000', '33.0000']);
    expect(sumMoney(parts, 'JPY').equals(Money.of('100', 'JPY'))).toBe(true);
  });

  it('rejects degenerate weightings', () => {
    const total = Money.of('100', 'PHP');
    expect(() => total.allocate([])).toThrow(MoneyError);
    expect(() => total.allocate([0, 0])).toThrow(MoneyError);
    expect(() => total.allocate([1, -1])).toThrow(MoneyError);
  });

  it('preserves the total across many parts', () => {
    // A 360-month schedule is the realistic worst case for accumulated drift.
    const total = Money.of('1000000.07', 'PHP');
    const parts = total.allocate(Array.from({ length: 360 }, () => 1));
    expect(parts).toHaveLength(360);
    expect(sumMoney(parts, 'PHP').equals(total)).toBe(true);
  });
});

describe('Money rounding', () => {
  it('distinguishes HALF_UP from HALF_EVEN at the midpoint', () => {
    // Banker's rounding is unbiased across many operations; commercial rounding
    // is not. Which one applies is a policy decision, so it is always explicit.
    expect(Money.of('2.505', 'PHP').roundToCurrency(RoundingMode.HALF_UP).toString()).toBe('2.5100');
    expect(Money.of('2.505', 'PHP').roundToCurrency(RoundingMode.HALF_EVEN).toString()).toBe('2.5000');
    expect(Money.of('2.515', 'PHP').roundToCurrency(RoundingMode.HALF_EVEN).toString()).toBe('2.5200');
  });

  it('applies directional modes correctly for negative amounts', () => {
    const negative = Money.of('-2.555', 'PHP');
    expect(negative.roundToCurrency(RoundingMode.FLOOR).toString()).toBe('-2.5600');
    expect(negative.roundToCurrency(RoundingMode.CEILING).toString()).toBe('-2.5500');
    expect(negative.roundToCurrency(RoundingMode.DOWN).toString()).toBe('-2.5500');
    expect(negative.roundToCurrency(RoundingMode.UP).toString()).toBe('-2.5600');
  });

  it('rounds to whole units for a zero-decimal currency', () => {
    expect(Money.of('1234.56', 'JPY').roundToCurrency(RoundingMode.HALF_UP).toString()).toBe(
      '1235.0000',
    );
  });
});

describe('Money comparison', () => {
  it('orders amounts', () => {
    const small = Money.of('100', 'PHP');
    const large = Money.of('200', 'PHP');
    expect(small.lessThan(large)).toBe(true);
    expect(large.greaterThan(small)).toBe(true);
    expect(small.compare(large)).toBe(-1);
    expect(small.compare(small)).toBe(0);
  });

  it('treats zero as neither positive nor negative', () => {
    const zero = Money.zero('PHP');
    expect(zero.isZero()).toBe(true);
    expect(zero.isPositive()).toBe(false);
    expect(zero.isNegative()).toBe(false);
  });

  it('selects extremes', () => {
    const a = Money.of('100', 'PHP');
    const b = Money.of('250', 'PHP');
    expect(maxMoney(a, b).toString()).toBe('250.0000');
    expect(minMoney(a, b).toString()).toBe('100.0000');
  });
});

describe('Money conversion', () => {
  it('serialises as a string, never a JSON number', () => {
    // A JSON number puts the value back through a double on the way out, which
    // defeats the entire purpose of storing it exactly.
    const json = Money.of('1234.56', 'PHP').toJSON();
    expect(json).toEqual({ amount: '1234.5600', currency: 'PHP' });
    expect(typeof json.amount).toBe('string');
  });

  it('never uses exponential notation for large amounts', () => {
    expect(Money.of('10000000', 'PHP').toString()).toBe('10000000.0000');
  });

  it('converts to minor units per currency', () => {
    expect(Money.of('123.45', 'PHP').toMinorUnits()).toBe(12345n);
    expect(Money.of('12345', 'JPY').toMinorUnits()).toBe(12345n);
  });

  it('round-trips through minor units', () => {
    const original = Money.of('98765.43', 'PHP');
    expect(Money.fromMinorUnits(original.toMinorUnits(), 'PHP').equals(original)).toBe(true);
  });

  it('round-trips through its string form, as it must to survive PostgreSQL', () => {
    const original = Money.of('87654.3210', 'PHP');
    expect(Money.of(original.toString(), 'PHP').equals(original)).toBe(true);
  });
});

describe('sumMoney', () => {
  it('returns zero for an empty list', () => {
    expect(sumMoney([], 'PHP').isZero()).toBe(true);
  });

  it('sums exactly across many small amounts', () => {
    // 1000 x 0.01 must be exactly 10.00, not 9.999999999999831.
    const amounts = Array.from({ length: 1000 }, () => Money.of('0.01', 'PHP'));
    expect(sumMoney(amounts, 'PHP').toString()).toBe('10.0000');
  });
});
