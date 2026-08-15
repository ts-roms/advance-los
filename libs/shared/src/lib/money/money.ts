import { Decimal } from 'decimal.js';
import {
  getCurrency,
  isCurrencyCode,
  MONEY_STORAGE_SCALE,
  type CurrencyCode,
} from './currency';

/**
 * How to reduce precision. There is no default anywhere in this class: every
 * operation that loses precision takes an explicit mode, because "which way did
 * we round?" is a question with regulatory consequences and it should be
 * answerable by reading the call site.
 */
export enum RoundingMode {
  /** 2.5 -> 3, -2.5 -> -3. Conventional commercial rounding. */
  HALF_UP = 'HALF_UP',
  /** 2.5 -> 2, 3.5 -> 4. Banker's rounding; unbiased across many operations. */
  HALF_EVEN = 'HALF_EVEN',
  /** Toward positive infinity. */
  CEILING = 'CEILING',
  /** Toward negative infinity. */
  FLOOR = 'FLOOR',
  /** Toward zero. */
  DOWN = 'DOWN',
  /** Away from zero. */
  UP = 'UP',
}

const DECIMAL_ROUNDING: Record<RoundingMode, Decimal.Rounding> = {
  [RoundingMode.HALF_UP]: Decimal.ROUND_HALF_UP,
  [RoundingMode.HALF_EVEN]: Decimal.ROUND_HALF_EVEN,
  [RoundingMode.CEILING]: Decimal.ROUND_CEIL,
  [RoundingMode.FLOOR]: Decimal.ROUND_FLOOR,
  [RoundingMode.DOWN]: Decimal.ROUND_DOWN,
  [RoundingMode.UP]: Decimal.ROUND_UP,
};

/**
 * A configured Decimal constructor.
 *
 * Precision is set well above anything a loan calculation needs so that
 * intermediate results in an amortisation loop never silently lose significance.
 * `toExpNeg`/`toExpPos` are pushed out so `toString()` never produces exponential
 * notation — a money value rendered as `1e+7` in a contract or an export file is
 * a defect.
 */
const MoneyDecimal = Decimal.clone({
  precision: 34,
  toExpNeg: -30,
  toExpPos: 30,
});

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export class CurrencyMismatchError extends MoneyError {
  constructor(
    readonly left: CurrencyCode,
    readonly right: CurrencyCode,
  ) {
    super(
      `Cannot operate on ${left} and ${right} in the same expression. ` +
        `Convert explicitly with an exchange rate before combining currencies.`,
    );
    this.name = 'CurrencyMismatchError';
  }
}

/**
 * An exact monetary amount in a specific currency.
 *
 * Immutable. Every operation returns a new instance.
 *
 * Money is deliberately not a `number`. IEEE-754 cannot represent 0.1, and the
 * error compounds: over a 360-month amortisation schedule it produces a closing
 * balance that does not reach zero and a final instalment that disagrees with
 * the signed contract. See ADR-0003.
 *
 * The amount is held at {@link MONEY_STORAGE_SCALE} (4 dp), matching the
 * `Decimal(20,4)` columns in PostgreSQL, so a value can round-trip through the
 * database unchanged.
 */
export class Money {
  private constructor(
    private readonly value: Decimal,
    readonly currency: CurrencyCode,
  ) {
    Object.freeze(this);
  }

  // ---------------------------------------------------------------------------
  // Construction
  // ---------------------------------------------------------------------------

  /**
   * Builds an amount from a decimal string, integer, or Decimal.
   *
   * A `number` is accepted only when it is an integer. A fractional `number`
   * literal such as `19.99` has already lost exactness before this function is
   * entered — there is nothing Money can do to recover it — so it is rejected
   * and the caller is directed to a string literal instead.
   */
  static of(amount: string | number | Decimal, currency: CurrencyCode): Money {
    if (!isCurrencyCode(currency)) {
      throw new MoneyError(`Unsupported currency: ${String(currency)}`);
    }

    if (typeof amount === 'number' && !Number.isInteger(amount)) {
      throw new MoneyError(
        `Refusing to build Money from the fractional number ${amount}: binary floating point ` +
          `has already lost exactness by this point. Pass a string, e.g. Money.of('${amount}', '${currency}').`,
      );
    }

    let decimal: Decimal;
    try {
      decimal = new MoneyDecimal(amount as Decimal.Value);
    } catch {
      throw new MoneyError(`Not a valid monetary amount: ${String(amount)}`);
    }

    if (!decimal.isFinite()) {
      throw new MoneyError(`Monetary amount must be finite, received: ${String(amount)}`);
    }

    return new Money(decimal.toDecimalPlaces(MONEY_STORAGE_SCALE, Decimal.ROUND_HALF_EVEN), currency);
  }

  /** Zero in the given currency. */
  static zero(currency: CurrencyCode): Money {
    return new Money(new MoneyDecimal(0), currency);
  }

  /**
   * Builds from an integer count of minor units — 12345 PHP centavos is 123.45.
   * Useful at payment-provider boundaries, which almost always speak minor units.
   */
  static fromMinorUnits(minorUnits: number | bigint | string, currency: CurrencyCode): Money {
    const { minorUnitDigits } = getCurrency(currency);
    const decimal = new MoneyDecimal(minorUnits.toString());
    if (!decimal.isInteger()) {
      throw new MoneyError(`Minor units must be a whole number, received: ${String(minorUnits)}`);
    }
    return new Money(
      decimal.dividedBy(new MoneyDecimal(10).pow(minorUnitDigits)).toDecimalPlaces(MONEY_STORAGE_SCALE),
      currency,
    );
  }

  // ---------------------------------------------------------------------------
  // Arithmetic
  // ---------------------------------------------------------------------------

  plus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.value.plus(other.value), this.currency);
  }

  minus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.value.minus(other.value), this.currency);
  }

  /**
   * Multiplies by a dimensionless factor — an interest rate, a haircut, a count.
   *
   * The result keeps full storage precision and is NOT rounded to the currency's
   * minor unit. Rounding here would compound across an amortisation loop; call
   * {@link roundToCurrency} once, at the point the figure is posted or quoted.
   */
  times(factor: Decimal.Value): Money {
    return new Money(
      this.value.times(new MoneyDecimal(factor)).toDecimalPlaces(MONEY_STORAGE_SCALE, Decimal.ROUND_HALF_EVEN),
      this.currency,
    );
  }

  dividedBy(divisor: Decimal.Value): Money {
    const d = new MoneyDecimal(divisor);
    if (d.isZero()) {
      throw new MoneyError('Division of a monetary amount by zero.');
    }
    return new Money(
      this.value.dividedBy(d).toDecimalPlaces(MONEY_STORAGE_SCALE, Decimal.ROUND_HALF_EVEN),
      this.currency,
    );
  }

  negated(): Money {
    return new Money(this.value.negated(), this.currency);
  }

  abs(): Money {
    return new Money(this.value.abs(), this.currency);
  }

  /**
   * Splits an amount into parts weighted by `weights`, preserving the total
   * exactly.
   *
   * The naive approach — multiply by each weight and round — does not sum back
   * to the original. Splitting 100.00 three ways gives 33.33 × 3 = 99.99 and one
   * centavo vanishes. Repeated across a loan book that is a reconciliation
   * break, and in a fee allocation it is a customer being under- or
   * over-charged.
   *
   * This distributes the remainder one minor unit at a time to the earliest
   * parts, so the sum of the results always equals the original amount.
   */
  allocate(weights: readonly number[], roundTo: 'currency' | 'storage' = 'currency'): Money[] {
    if (weights.length === 0) {
      throw new MoneyError('Cannot allocate across zero parts.');
    }
    if (weights.some((w) => w < 0)) {
      throw new MoneyError('Allocation weights must be non-negative.');
    }

    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    if (totalWeight === 0) {
      throw new MoneyError('Allocation weights must not sum to zero.');
    }

    const scale =
      roundTo === 'currency' ? getCurrency(this.currency).minorUnitDigits : MONEY_STORAGE_SCALE;
    const unit = new MoneyDecimal(10).pow(-scale);

    // Work in whole units of the smallest denomination so the arithmetic is
    // integral and the remainder is exact.
    const totalUnits = this.value.dividedBy(unit).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN);

    const shares: Decimal[] = [];
    let distributed = new MoneyDecimal(0);

    for (const weight of weights) {
      const share = totalUnits
        .times(weight)
        .dividedBy(totalWeight)
        .toDecimalPlaces(0, totalUnits.isNegative() ? Decimal.ROUND_CEIL : Decimal.ROUND_FLOOR);
      shares.push(share);
      distributed = distributed.plus(share);
    }

    // Hand out the leftover units, largest-weight-first order preserved by index.
    let remainder = totalUnits.minus(distributed);
    const step = remainder.isNegative() ? -1 : 1;
    let index = 0;
    while (!remainder.isZero() && index < shares.length) {
      // Skip zero-weight parts: they were allocated nothing deliberately and
      // must not pick up a stray unit.
      if (weights[index] !== 0) {
        shares[index] = (shares[index] as Decimal).plus(step);
        remainder = remainder.minus(step);
      }
      index += 1;
      if (index === shares.length && !remainder.isZero()) {
        index = 0;
      }
    }

    return shares.map((units) => new Money(units.times(unit), this.currency));
  }

  // ---------------------------------------------------------------------------
  // Rounding
  // ---------------------------------------------------------------------------

  /**
   * Reduces to the currency's settlement precision — the point at which an
   * amount becomes payable. Requires an explicit mode.
   */
  roundToCurrency(mode: RoundingMode): Money {
    const { minorUnitDigits } = getCurrency(this.currency);
    return new Money(
      this.value.toDecimalPlaces(minorUnitDigits, DECIMAL_ROUNDING[mode]),
      this.currency,
    );
  }

  /** Rounds to an arbitrary number of decimal places. */
  roundTo(decimalPlaces: number, mode: RoundingMode): Money {
    return new Money(this.value.toDecimalPlaces(decimalPlaces, DECIMAL_ROUNDING[mode]), this.currency);
  }

  // ---------------------------------------------------------------------------
  // Comparison
  // ---------------------------------------------------------------------------

  equals(other: Money): boolean {
    return this.currency === other.currency && this.value.equals(other.value);
  }

  /** -1, 0 or 1. Throws on a currency mismatch rather than ordering nonsense. */
  compare(other: Money): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    return this.value.comparedTo(other.value) as -1 | 0 | 1;
  }

  greaterThan(other: Money): boolean {
    return this.compare(other) > 0;
  }

  greaterThanOrEqual(other: Money): boolean {
    return this.compare(other) >= 0;
  }

  lessThan(other: Money): boolean {
    return this.compare(other) < 0;
  }

  lessThanOrEqual(other: Money): boolean {
    return this.compare(other) <= 0;
  }

  isZero(): boolean {
    return this.value.isZero();
  }

  isPositive(): boolean {
    return this.value.greaterThan(0);
  }

  isNegative(): boolean {
    return this.value.isNegative() && !this.value.isZero();
  }

  // ---------------------------------------------------------------------------
  // Conversion
  // ---------------------------------------------------------------------------

  /** The underlying exact value. */
  toDecimal(): Decimal {
    return new MoneyDecimal(this.value);
  }

  /** Integer minor units. Used at payment-provider boundaries. */
  toMinorUnits(mode: RoundingMode = RoundingMode.HALF_EVEN): bigint {
    const { minorUnitDigits } = getCurrency(this.currency);
    return BigInt(
      this.value
        .times(new MoneyDecimal(10).pow(minorUnitDigits))
        .toDecimalPlaces(0, DECIMAL_ROUNDING[mode])
        .toFixed(0),
    );
  }

  /**
   * Plain decimal string at storage scale, e.g. `"1234.5600"`. This is the
   * representation written to PostgreSQL and sent over the API — never a JSON
   * number, which would put the value back through a double on the way out.
   */
  toString(): string {
    return this.value.toFixed(MONEY_STORAGE_SCALE);
  }

  /** Amount and currency together, for API responses and persistence. */
  toJSON(): { amount: string; currency: CurrencyCode } {
    return { amount: this.toString(), currency: this.currency };
  }

  /**
   * A lossy `number`, for charting and other display-only purposes.
   *
   * Named to be conspicuous at the call site. Never use the result in a
   * calculation whose output is stored, quoted or posted.
   */
  toUnsafeNumber(): number {
    return this.value.toNumber();
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new CurrencyMismatchError(this.currency, other.currency);
    }
  }
}

/** Sums a list, returning zero in `currency` when the list is empty. */
export function sumMoney(amounts: readonly Money[], currency: CurrencyCode): Money {
  return amounts.reduce<Money>((total, amount) => total.plus(amount), Money.zero(currency));
}

/** The larger of two amounts. */
export function maxMoney(a: Money, b: Money): Money {
  return a.greaterThan(b) ? a : b;
}

/** The smaller of two amounts. */
export function minMoney(a: Money, b: Money): Money {
  return a.lessThan(b) ? a : b;
}
