import { Decimal } from 'decimal.js';
import { PERIODS_PER_YEAR, type InterestMethod, type RepaymentFrequency } from '@los/shared';

/**
 * Interest arithmetic.
 *
 * Every function here is pure and takes a Decimal or a decimal string. No
 * floats, no `Math.pow` on a rate — an annuity factor raised to the power of 360
 * accumulates enough error in double precision to shift a monthly instalment by
 * centavos, which then fails to reconcile against the signed contract.
 */

/** Working precision. Well above what any schedule needs, so intermediates keep significance. */
const RateDecimal = Decimal.clone({ precision: 40, toExpNeg: -40, toExpPos: 40 });

/**
 * Converts a nominal annual rate to the rate for one repayment period.
 *
 * Uses simple division (`annual / periods`) rather than the compounded
 * equivalent `(1 + annual)^(1/periods) - 1`.
 *
 * That is deliberate and it is what consumer lending disclosure actually
 * requires: a quoted "18% per annum, monthly rests" means 1.5% per month. Using
 * the compounded form would produce 1.3888% and an instalment that disagrees
 * with every competitor's quote and with the borrower's own arithmetic.
 */
export function periodicRate(
  annualRate: Decimal.Value,
  frequency: RepaymentFrequency,
): Decimal {
  const periods = PERIODS_PER_YEAR[frequency];
  return new RateDecimal(annualRate).dividedBy(periods);
}

/**
 * The level instalment for a reducing-balance (annuity) loan.
 *
 *            P · i
 *   A = ─────────────────
 *        1 − (1 + i)^−n
 *
 * where P is principal, i the periodic rate and n the number of periods.
 *
 * The zero-rate case is not a rounding artefact to be guarded against — it is a
 * real product. Staff hardship restructures and promotional motorcycle offers
 * are genuinely 0%, and the formula above divides by zero there, so it is
 * handled explicitly as simple division.
 */
export function annuityInstalment(
  principal: Decimal.Value,
  ratePerPeriod: Decimal.Value,
  periods: number,
): Decimal {
  if (periods <= 0) {
    throw new Error('An instalment requires at least one period.');
  }

  const P = new RateDecimal(principal);
  const i = new RateDecimal(ratePerPeriod);

  if (i.isZero()) {
    return P.dividedBy(periods);
  }
  if (i.isNegative()) {
    throw new Error('A negative interest rate is not supported.');
  }

  // (1 + i)^-n
  const discountFactor = i.plus(1).pow(-periods);
  return P.times(i).dividedBy(new RateDecimal(1).minus(discountFactor));
}

/**
 * Total interest under the flat method.
 *
 * Interest accrues on the *original* principal for the whole term, regardless of
 * repayment. Common in motorcycle and appliance lending.
 *
 * Worth stating plainly because the difference is large and routinely
 * misunderstood: a "12% flat" loan over 24 months costs roughly the same as a
 * 21–22% reducing-balance loan. The two rates are not comparable, which is why
 * `effectiveAnnualRate` below exists.
 */
export function flatInterestTotal(
  principal: Decimal.Value,
  annualRate: Decimal.Value,
  periods: number,
  frequency: RepaymentFrequency,
): Decimal {
  const years = new RateDecimal(periods).dividedBy(PERIODS_PER_YEAR[frequency]);
  return new RateDecimal(principal).times(annualRate).times(years);
}

/** The level instalment for a flat-rate loan. */
export function flatInstalment(
  principal: Decimal.Value,
  annualRate: Decimal.Value,
  periods: number,
  frequency: RepaymentFrequency,
): Decimal {
  const total = new RateDecimal(principal).plus(
    flatInterestTotal(principal, annualRate, periods, frequency),
  );
  return total.dividedBy(periods);
}

/**
 * The instalment for a product, dispatched on its interest method.
 *
 * This is the single place the five products' pricing differs, and it is a
 * `switch` over configuration rather than five classes.
 */
export function instalmentFor(
  method: InterestMethod,
  principal: Decimal.Value,
  annualRate: Decimal.Value,
  periods: number,
  frequency: RepaymentFrequency,
): Decimal {
  switch (method) {
    case 'REDUCING_BALANCE':
    case 'SIMPLE_ACTUAL_365':
      return annuityInstalment(principal, periodicRate(annualRate, frequency), periods);
    case 'FLAT':
      return flatInstalment(principal, annualRate, periods, frequency);
    case 'DISCOUNTED': {
      // Interest is deducted up front, so the borrower receives less than the
      // face principal but repays the face principal in level instalments.
      return new RateDecimal(principal).dividedBy(periods);
    }
    default: {
      const exhaustive: never = method;
      throw new Error(`Unsupported interest method: ${String(exhaustive)}`);
    }
  }
}

/**
 * Net proceeds for a discounted loan — what the borrower actually receives.
 */
export function discountedProceeds(
  principal: Decimal.Value,
  annualRate: Decimal.Value,
  periods: number,
  frequency: RepaymentFrequency,
): Decimal {
  const interest = flatInterestTotal(principal, annualRate, periods, frequency);
  return new RateDecimal(principal).minus(interest);
}

/**
 * The effective annual rate implied by a principal and a level instalment.
 *
 * Solves for the periodic rate by bisection — the annuity equation has no
 * closed-form inverse — then annualises it.
 *
 * This is what makes a flat-rate quote comparable to a reducing-balance one, and
 * it is what a disclosure statement must show. Bisection rather than
 * Newton-Raphson because it cannot diverge: the function is monotonic in the
 * bracket, so every iteration halves the interval and termination is guaranteed.
 */
export function effectiveAnnualRate(
  principal: Decimal.Value,
  instalment: Decimal.Value,
  periods: number,
  frequency: RepaymentFrequency,
  tolerance = new RateDecimal('1e-12'),
): Decimal {
  const P = new RateDecimal(principal);
  const A = new RateDecimal(instalment);

  if (P.isZero() || periods <= 0) return new RateDecimal(0);

  // No interest at all: the instalments exactly repay the principal.
  if (A.times(periods).lessThanOrEqualTo(P)) return new RateDecimal(0);

  // Present value of an annuity at rate i, minus the principal. Monotonically
  // decreasing in i, so it has exactly one root in the bracket.
  const netPresentValue = (i: Decimal): Decimal => {
    if (i.isZero()) return A.times(periods).minus(P);
    return A.times(new RateDecimal(1).minus(i.plus(1).pow(-periods)))
      .dividedBy(i)
      .minus(P);
  };

  let low = new RateDecimal(0);
  // 100% per period is far above any lawful consumer rate and brackets the root.
  let high = new RateDecimal(1);

  for (let iteration = 0; iteration < 200; iteration += 1) {
    const mid = low.plus(high).dividedBy(2);
    const value = netPresentValue(mid);
    if (value.abs().lessThan(tolerance) || high.minus(low).lessThan(tolerance)) {
      return mid.times(PERIODS_PER_YEAR[frequency]);
    }
    if (value.isPositive()) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return low.plus(high).dividedBy(2).times(PERIODS_PER_YEAR[frequency]);
}
