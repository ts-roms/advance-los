import { Decimal } from 'decimal.js';
import { Money, RoundingMode, sumMoney, type CurrencyCode } from '@los/shared';

/**
 * Affordability calculation.
 *
 * The brief's pipeline, as pure functions:
 *
 *   gross income → recognition haircuts → statutory deductions
 *     → existing obligations → proposed instalment → disposable income → DTI
 *
 * Every intermediate is retained on the result: the assessment row stores the
 * full picture, because a decision that rests on "DTI was 0.31" must be able to
 * show how 0.31 was arrived at.
 */

export interface IncomeInput {
  type: string;
  frequency: 'DAILY' | 'WEEKLY' | 'SEMI_MONTHLY' | 'MONTHLY' | 'QUARTERLY' | 'ANNUALLY';
  /** Gross amount per frequency period, as a decimal string. */
  grossAmount: string;
  /** Statutory and other deductions per period. */
  deductionsAmount: string;
  isVerified: boolean;
}

export interface LiabilityInput {
  type: string;
  monthlyPayment: string;
  isIncludedInDti: boolean;
}

/**
 * Recognition haircuts by income type.
 *
 * Policy defaults, expressed as fractions of the declared amount that count
 * toward affordability. Basic salary counts in full; commission is volatile and
 * counts at half; a one-off bonus counts for nothing. These belong in product
 * configuration eventually — they are here as named defaults so the calculation
 * never silently treats a bonus like a salary.
 */
export const DEFAULT_INCOME_HAIRCUTS: Readonly<Record<string, string>> = {
  BASIC_SALARY: '1.00',
  ALLOWANCE: '0.80',
  OVERTIME: '0.50',
  COMMISSION: '0.50',
  BONUS: '0.00',
  THIRTEENTH_MONTH: '0.00',
  BUSINESS_INCOME: '0.70',
  RENTAL_INCOME: '0.70',
  REMITTANCE: '0.50',
  PENSION: '1.00',
  INVESTMENT: '0.50',
  OTHER: '0.50',
};

/**
 * Periods per month, for normalising income frequencies.
 *
 * DAILY assumes a five-day week (260 working days over 12 months); this is a
 * policy default and is deliberately visible here rather than buried in
 * arithmetic.
 */
const PERIODS_PER_MONTH: Readonly<Record<IncomeInput['frequency'], string>> = {
  DAILY: (260 / 12).toFixed(6),
  WEEKLY: (52 / 12).toFixed(6),
  SEMI_MONTHLY: '2',
  MONTHLY: '1',
  QUARTERLY: (1 / 3).toFixed(6),
  ANNUALLY: (1 / 12).toFixed(6),
};

export interface AffordabilityInput {
  currency: CurrencyCode;
  incomes: readonly IncomeInput[];
  liabilities: readonly LiabilityInput[];
  /** The instalment of the loan being assessed. */
  proposedInstalment: Money;
  /** Maximum DTI from the product version, as a decimal-fraction string. */
  maxDebtToIncomeRatio: string;
  /** Haircut overrides; defaults apply where absent. */
  haircuts?: Readonly<Record<string, string>>;
  /**
   * Whether unverified income counts. Policy default is false: an amount the
   * customer typed and nobody corroborated is a claim, not income.
   */
  includeUnverifiedIncome?: boolean;
}

export interface AffordabilityResult {
  currency: CurrencyCode;
  grossMonthlyIncome: Money;
  /** After per-type haircuts. The figure everything downstream uses. */
  recognisedMonthlyIncome: Money;
  statutoryDeductions: Money;
  netMonthlyIncome: Money;
  existingMonthlyObligations: Money;
  proposedInstalment: Money;
  totalMonthlyObligations: Money;
  disposableIncome: Money;
  /** total obligations / recognised income, as a 6dp decimal string. */
  debtToIncomeRatio: string;
  /** Whether the DTI clears the product's limit. */
  withinDtiLimit: boolean;
  /**
   * The largest instalment that keeps DTI at the limit. What a counter-offer is
   * built from when the requested amount fails.
   */
  maxAffordableInstalment: Money;
  /** Per-income recognition detail, for the assessment record. */
  incomeBreakdown: {
    type: string;
    monthlyGross: string;
    haircut: string;
    recognised: string;
    included: boolean;
  }[];
}

export class AffordabilityError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AffordabilityError';
  }
}

/** Normalises an income line to a monthly Money amount. */
function toMonthly(amount: string, frequency: IncomeInput['frequency'], currency: CurrencyCode): Money {
  return Money.of(amount, currency).times(PERIODS_PER_MONTH[frequency]);
}

export function assessAffordability(input: AffordabilityInput): AffordabilityResult {
  const { currency } = input;
  const haircuts = { ...DEFAULT_INCOME_HAIRCUTS, ...input.haircuts };
  const includeUnverified = input.includeUnverifiedIncome ?? false;

  if (input.incomes.length === 0) {
    throw new AffordabilityError(
      'INSUFFICIENT_INCOME_DATA',
      'At least one income source is required to assess affordability.',
    );
  }

  // --- Income recognition ----------------------------------------------------
  let grossMonthlyIncome = Money.zero(currency);
  let recognisedMonthlyIncome = Money.zero(currency);
  let statutoryDeductions = Money.zero(currency);

  const incomeBreakdown: AffordabilityResult['incomeBreakdown'] = [];

  for (const income of input.incomes) {
    const monthlyGross = toMonthly(income.grossAmount, income.frequency, currency);
    const monthlyDeductions = toMonthly(income.deductionsAmount, income.frequency, currency);
    const haircut = haircuts[income.type] ?? haircuts['OTHER'] ?? '0.50';

    const included = income.isVerified || includeUnverified;
    const recognised = included ? monthlyGross.times(haircut) : Money.zero(currency);

    grossMonthlyIncome = grossMonthlyIncome.plus(monthlyGross);
    if (included) {
      recognisedMonthlyIncome = recognisedMonthlyIncome.plus(recognised);
      statutoryDeductions = statutoryDeductions.plus(monthlyDeductions);
    }

    incomeBreakdown.push({
      type: income.type,
      monthlyGross: monthlyGross.toString(),
      haircut,
      recognised: recognised.toString(),
      included,
    });
  }

  if (!recognisedMonthlyIncome.isPositive()) {
    throw new AffordabilityError(
      'INSUFFICIENT_INCOME_DATA',
      'No verified income is available. Verify at least one income source before assessing.',
    );
  }

  const netMonthlyIncome = recognisedMonthlyIncome.minus(statutoryDeductions);

  // --- Obligations -----------------------------------------------------------
  const existingMonthlyObligations = sumMoney(
    input.liabilities
      .filter((liability) => liability.isIncludedInDti)
      .map((liability) => Money.of(liability.monthlyPayment, currency)),
    currency,
  );

  const totalMonthlyObligations = existingMonthlyObligations.plus(input.proposedInstalment);
  const disposableIncome = netMonthlyIncome.minus(totalMonthlyObligations);

  // --- Ratio -----------------------------------------------------------------
  // DTI is computed against *recognised* income, not gross: the haircuts exist
  // precisely because gross overstates repayment capacity.
  const dti = totalMonthlyObligations
    .toDecimal()
    .dividedBy(recognisedMonthlyIncome.toDecimal())
    .toDecimalPlaces(6, Decimal.ROUND_HALF_UP);

  const limit = new Decimal(input.maxDebtToIncomeRatio);

  // The instalment headroom implied by the limit: limit × income − existing.
  // Clamped at zero — a customer already over the limit has no headroom, not
  // negative headroom.
  const headroom = recognisedMonthlyIncome
    .times(input.maxDebtToIncomeRatio)
    .minus(existingMonthlyObligations);
  const maxAffordableInstalment = headroom.isNegative()
    ? Money.zero(currency)
    : headroom.roundToCurrency(RoundingMode.DOWN);

  return {
    currency,
    grossMonthlyIncome,
    recognisedMonthlyIncome,
    statutoryDeductions,
    netMonthlyIncome,
    existingMonthlyObligations,
    proposedInstalment: input.proposedInstalment,
    totalMonthlyObligations,
    disposableIncome,
    debtToIncomeRatio: dti.toFixed(6),
    withinDtiLimit: dti.lessThanOrEqualTo(limit),
    maxAffordableInstalment,
    incomeBreakdown,
  };
}
