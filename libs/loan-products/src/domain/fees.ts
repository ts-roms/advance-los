import { Money, RoundingMode, maxMoney, minMoney, sumMoney, type CurrencyCode } from '@los/shared';

/**
 * Fee calculation.
 *
 * Fees are configuration (`product_fee` rows), so this dispatches on the stored
 * calculation and timing rather than knowing anything about specific products.
 */

export type FeeCalculation =
  | 'FIXED'
  | 'PERCENTAGE_OF_PRINCIPAL'
  | 'PERCENTAGE_OF_COLLATERAL_VALUE'
  | 'PERCENTAGE_OF_INSTALMENT'
  | 'TIERED';

export type FeeTiming =
  | 'DEDUCTED_FROM_PROCEEDS'
  | 'CAPITALISED'
  | 'PAID_UPFRONT'
  | 'AMORTISED'
  | 'ON_EVENT';

export interface FeeDefinition {
  id: string;
  type: string;
  name: string;
  calculation: FeeCalculation;
  timing: FeeTiming;
  /** Cash amount for FIXED. */
  amount?: string | null;
  /** Decimal fraction for the percentage calculations. */
  rate?: string | null;
  minAmount?: string | null;
  maxAmount?: string | null;
  /** Band table for TIERED: [{ upTo: 100000, amount: 500 }, { upTo: null, amount: 1500 }] */
  tiers?: readonly { upTo: string | number | null; amount: string | number }[] | null;
  isOptional?: boolean;
}

export interface FeeBasis {
  principal: Money;
  collateralValue?: Money | null;
  instalment?: Money | null;
}

export interface CalculatedFee {
  id: string;
  type: string;
  name: string;
  timing: FeeTiming;
  amount: Money;
}

/**
 * Computes one fee against the basis.
 *
 * Floors and caps are applied *after* calculation, which is the order that makes
 * a percentage fee behave as advertised: "3% of principal, minimum 1,000,
 * maximum 15,000".
 */
export function calculateFee(fee: FeeDefinition, basis: FeeBasis): Money {
  const currency: CurrencyCode = basis.principal.currency;
  let computed: Money;

  switch (fee.calculation) {
    case 'FIXED':
      computed = Money.of(fee.amount ?? '0', currency);
      break;

    case 'PERCENTAGE_OF_PRINCIPAL':
      computed = basis.principal.times(fee.rate ?? '0');
      break;

    case 'PERCENTAGE_OF_COLLATERAL_VALUE':
      // A collateral-based fee on an application with no collateral is zero
      // rather than an error: the same product version may be quoted before the
      // collateral has been captured.
      computed = basis.collateralValue
        ? basis.collateralValue.times(fee.rate ?? '0')
        : Money.zero(currency);
      break;

    case 'PERCENTAGE_OF_INSTALMENT':
      computed = basis.instalment
        ? basis.instalment.times(fee.rate ?? '0')
        : Money.zero(currency);
      break;

    case 'TIERED': {
      computed = Money.of(resolveTier(fee, basis.principal) ?? '0', currency);
      break;
    }

    default: {
      const exhaustive: never = fee.calculation;
      throw new Error(`Unsupported fee calculation: ${String(exhaustive)}`);
    }
  }

  if (fee.minAmount != null) {
    computed = maxMoney(computed, Money.of(fee.minAmount, currency));
  }
  if (fee.maxAmount != null) {
    computed = minMoney(computed, Money.of(fee.maxAmount, currency));
  }

  return computed.roundToCurrency(RoundingMode.HALF_UP);
}

/**
 * Finds the applicable band.
 *
 * Bands are upper-bound inclusive and evaluated in order; a `null` bound is the
 * open-ended top band. A principal that matches no band yields null, which the
 * caller treats as zero — a gap in the table is a configuration error that
 * should not silently charge the last band's amount.
 */
function resolveTier(fee: FeeDefinition, principal: Money): string | null {
  for (const tier of fee.tiers ?? []) {
    if (tier.upTo === null) return String(tier.amount);
    if (principal.lessThanOrEqual(Money.of(String(tier.upTo), principal.currency))) {
      return String(tier.amount);
    }
  }
  return null;
}

export interface FeeSummary {
  fees: CalculatedFee[];
  /** Taken out of the disbursement. */
  deductedFromProceeds: Money;
  /** Added to the financed principal. */
  capitalised: Money;
  /** Payable by the borrower before release. */
  paidUpfront: Money;
  /** Spread across the schedule. */
  amortised: Money;
  /** Everything except event-triggered charges, which are not yet incurred. */
  totalAtOrigination: Money;
}

/**
 * Computes every fee for a quote and groups them by when they fall due.
 *
 * The grouping is what makes an offer honest. A borrower asking for 100,000
 * with 3,500 of fees deducted receives 96,500, and the difference between the
 * amount approved and the amount that reaches their account has to be stated
 * rather than discovered.
 *
 * `ON_EVENT` fees — late payment, prepayment — are computed but excluded from
 * the origination totals, because they have not been incurred.
 */
export function summariseFees(
  definitions: readonly FeeDefinition[],
  basis: FeeBasis,
  options: { includeOptional?: boolean } = {},
): FeeSummary {
  const currency = basis.principal.currency;
  const includeOptional = options.includeOptional ?? false;

  const fees = definitions
    .filter((definition) => includeOptional || !definition.isOptional)
    .map(
      (definition): CalculatedFee => ({
        id: definition.id,
        type: definition.type,
        name: definition.name,
        timing: definition.timing,
        amount: calculateFee(definition, basis),
      }),
    );

  const totalFor = (timing: FeeTiming): Money =>
    sumMoney(
      fees.filter((fee) => fee.timing === timing).map((fee) => fee.amount),
      currency,
    );

  const deductedFromProceeds = totalFor('DEDUCTED_FROM_PROCEEDS');
  const capitalised = totalFor('CAPITALISED');
  const paidUpfront = totalFor('PAID_UPFRONT');
  const amortised = totalFor('AMORTISED');

  return {
    fees,
    deductedFromProceeds,
    capitalised,
    paidUpfront,
    amortised,
    totalAtOrigination: deductedFromProceeds.plus(capitalised).plus(paidUpfront).plus(amortised),
  };
}
