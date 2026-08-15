import {
  Money,
  RoundingMode,
  type CurrencyCode,
  type InterestMethod,
  type RepaymentFrequency,
} from '@los/shared';
import { buildSchedule, type AmortizationSchedule } from './amortization';
import { effectiveAnnualRate } from './interest';
import { summariseFees, type FeeDefinition, type FeeSummary } from './fees';

/**
 * Quotation — turning a product version plus a requested amount into the
 * numbers a customer is actually shown.
 *
 * Deliberately pure: it takes a plain description of the product terms rather
 * than a Prisma row, so the same function serves the customer portal's live
 * illustration, the staff portal's re-quote, and the offer letter, and can be
 * tested without a database.
 */

export interface QuoteProductTerms {
  currency: CurrencyCode;
  minAmount: string;
  maxAmount: string;
  amountStep?: string | null;
  minTermMonths: number;
  maxTermMonths: number;
  allowedTermMonths?: readonly number[];
  interestMethod: InterestMethod;
  repaymentFrequency: RepaymentFrequency;
  baseAnnualRate: string;
  riskPricingAdjustments?: Readonly<Record<string, number>> | null;
  firstPaymentOffsetDays: number;
  fees: readonly FeeDefinition[];
}

export interface QuoteRequest {
  amount: Money;
  termMonths: number;
  /** Applies the product's risk-based pricing adjustment when known. */
  riskGrade?: string | null;
  collateralValue?: Money | null;
  /** Defaults to today; injected so quotes are reproducible in tests. */
  quotedAt?: Date;
}

export interface Quote {
  amount: Money;
  termMonths: number;
  currency: CurrencyCode;
  annualRate: string;
  interestMethod: InterestMethod;
  instalment: Money;
  finalInstalment: Money;
  totalInterest: Money;
  totalFees: Money;
  totalRepayable: Money;
  /** What actually reaches the borrower's account. */
  netProceeds: Money;
  /** All-in cost expressed as an annual rate, for comparison across products. */
  effectiveAnnualRate: string;
  firstDueDate: Date;
  feeSummary: FeeSummary;
  schedule: AmortizationSchedule;
}

export class QuoteError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'QuoteError';
  }
}

/**
 * Validates a request against the product's bounds.
 *
 * Separated from `quote` so the wizard can validate as the customer types
 * without computing a full 360-row schedule on every keystroke.
 */
export function validateQuoteRequest(
  terms: QuoteProductTerms,
  request: { amount: Money; termMonths: number },
): { valid: boolean; errors: { field: string; code: string; message: string }[] } {
  const errors: { field: string; code: string; message: string }[] = [];

  const min = Money.of(terms.minAmount, terms.currency);
  const max = Money.of(terms.maxAmount, terms.currency);

  if (request.amount.lessThan(min) || request.amount.greaterThan(max)) {
    errors.push({
      field: 'amount',
      code: 'AMOUNT_OUT_OF_RANGE',
      message: `Choose an amount between ${min.toJSON().amount} and ${max.toJSON().amount}.`,
    });
  }

  if (terms.amountStep && Money.of(terms.amountStep, terms.currency).isPositive()) {
    const step = Money.of(terms.amountStep, terms.currency);
    const remainder = request.amount.toDecimal().modulo(step.toDecimal());
    if (!remainder.isZero()) {
      errors.push({
        field: 'amount',
        code: 'AMOUNT_NOT_ON_STEP',
        message: `Amount must be a multiple of ${step.toJSON().amount}.`,
      });
    }
  }

  const allowed = terms.allowedTermMonths ?? [];
  if (allowed.length > 0) {
    // An explicit list overrides the range: a product offering 12/18/24/36
    // months does not offer 30, even though it lies within the bounds.
    if (!allowed.includes(request.termMonths)) {
      errors.push({
        field: 'termMonths',
        code: 'TERM_NOT_ALLOWED',
        message: `Choose one of the available terms: ${allowed.join(', ')} months.`,
      });
    }
  } else if (
    request.termMonths < terms.minTermMonths ||
    request.termMonths > terms.maxTermMonths
  ) {
    errors.push({
      field: 'termMonths',
      code: 'TERM_OUT_OF_RANGE',
      message: `Choose a term between ${terms.minTermMonths} and ${terms.maxTermMonths} months.`,
    });
  }

  return { valid: errors.length === 0, errors };
}

/** The rate that applies once risk-based pricing is taken into account. */
export function resolveAnnualRate(terms: QuoteProductTerms, riskGrade?: string | null): string {
  const base = Number(terms.baseAnnualRate);
  const adjustment = riskGrade ? (terms.riskPricingAdjustments?.[riskGrade] ?? 0) : 0;
  return (base + adjustment).toFixed(6);
}

/**
 * Produces a complete quotation.
 *
 * Order matters here. Capitalised fees are added to the financed principal
 * *before* the schedule is built, because the borrower repays them with
 * interest; fees deducted from proceeds are subtracted afterwards, because they
 * reduce what is handed over without changing what is owed. Getting this
 * backwards understates either the instalment or the disbursement.
 */
export function quote(terms: QuoteProductTerms, request: QuoteRequest): Quote {
  const validation = validateQuoteRequest(terms, request);
  if (!validation.valid) {
    const first = validation.errors[0];
    throw new QuoteError(first?.code ?? 'INVALID_QUOTE', first?.message ?? 'Invalid quote request.');
  }

  const currency = terms.currency;
  const annualRate = resolveAnnualRate(terms, request.riskGrade);
  const quotedAt = request.quotedAt ?? new Date();

  const firstDueDate = new Date(quotedAt.getTime());
  firstDueDate.setUTCDate(firstDueDate.getUTCDate() + terms.firstPaymentOffsetDays);

  // First pass: fees that do not depend on the instalment.
  const preliminaryFees = summariseFees(terms.fees, {
    principal: request.amount,
    collateralValue: request.collateralValue ?? null,
    instalment: null,
  });

  // Capitalised fees are financed, so they join the principal.
  const financedPrincipal = request.amount.plus(preliminaryFees.capitalised);

  const schedule = buildSchedule({
    principal: financedPrincipal,
    annualRate,
    periods: request.termMonths,
    frequency: terms.repaymentFrequency,
    method: terms.interestMethod,
    firstDueDate,
    rounding: RoundingMode.HALF_UP,
  });

  // Second pass, now that the instalment is known — some charges are a
  // percentage of it.
  const feeSummary = summariseFees(terms.fees, {
    principal: request.amount,
    collateralValue: request.collateralValue ?? null,
    instalment: schedule.levelInstalment,
  });

  const netProceeds = request.amount.minus(feeSummary.deductedFromProceeds);

  const totalFees = feeSummary.deductedFromProceeds
    .plus(feeSummary.capitalised)
    .plus(feeSummary.paidUpfront)
    .plus(feeSummary.amortised);

  return {
    amount: request.amount,
    termMonths: request.termMonths,
    currency,
    annualRate,
    interestMethod: terms.interestMethod,
    instalment: schedule.levelInstalment,
    finalInstalment: schedule.finalInstalment,
    totalInterest: schedule.totalInterest,
    totalFees,
    totalRepayable: schedule.totalRepayable,
    netProceeds,
    // Computed against net proceeds, not the face amount: the true cost of
    // borrowing includes the fees taken out before the money arrives, which is
    // exactly what a disclosure statement must reflect.
    effectiveAnnualRate: effectiveAnnualRate(
      netProceeds.toDecimal(),
      schedule.levelInstalment.toDecimal(),
      request.termMonths,
      terms.repaymentFrequency,
    ).toFixed(6),
    firstDueDate,
    feeSummary,
    schedule,
  };
}
