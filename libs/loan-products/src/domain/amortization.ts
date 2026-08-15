import type { Decimal } from 'decimal.js';
import {
  Money,
  RoundingMode,
  sumMoney,
  type CurrencyCode,
  type InterestMethod,
  type RepaymentFrequency,
} from '@los/shared';
import { flatInterestTotal, instalmentFor, periodicRate } from './interest';

/**
 * Amortisation schedule generation.
 *
 * The property that matters most here, and the one every test below exists to
 * protect: **the schedule closes exactly.** After the final instalment the
 * outstanding balance is zero to the centavo, and the principal components sum
 * to exactly the principal advanced.
 *
 * This does not happen by itself. Rounding each instalment to centavos leaves a
 * residue that accumulates over the term; on a 360-month housing loan it is
 * routinely several pesos. A schedule that ends at 3.47 rather than 0.00 means
 * the loan never closes, the borrower is chased for a balance they do not owe,
 * and the general ledger does not balance.
 *
 * The remainder is therefore absorbed deliberately, in the final instalment,
 * where it is visible and explainable — rather than left to emerge.
 */

export interface ScheduleEntry {
  /** 1-based. */
  periodNumber: number;
  dueDate: Date;
  /** Balance before this instalment. */
  openingBalance: Money;
  instalment: Money;
  principal: Money;
  interest: Money;
  /** Balance after this instalment. Zero on the final row. */
  closingBalance: Money;
  /** Principal repaid so far, inclusive of this period. */
  cumulativePrincipal: Money;
  cumulativeInterest: Money;
}

export interface AmortizationSchedule {
  entries: ScheduleEntry[];
  principal: Money;
  totalInterest: Money;
  totalRepayable: Money;
  /** The level instalment before the final-period adjustment. */
  levelInstalment: Money;
  /** The final instalment, which absorbs the rounding residue. */
  finalInstalment: Money;
}

export interface AmortizationInput {
  principal: Money;
  /** Nominal annual rate as a decimal fraction: 0.18 is 18% p.a. */
  annualRate: Decimal.Value;
  periods: number;
  frequency: RepaymentFrequency;
  method: InterestMethod;
  firstDueDate: Date;
  /**
   * Rounding applied to each posted amount.
   *
   * HALF_UP by default: it is what borrowers expect when they check the
   * arithmetic, and a schedule is a document a customer reads.
   */
  rounding?: RoundingMode;
}

/** Advances a date by one repayment period, clamping to the end of short months. */
export function addPeriod(from: Date, frequency: RepaymentFrequency, count = 1): Date {
  const result = new Date(from.getTime());

  switch (frequency) {
    case 'WEEKLY':
      result.setUTCDate(result.getUTCDate() + 7 * count);
      return result;
    case 'BIWEEKLY':
      result.setUTCDate(result.getUTCDate() + 14 * count);
      return result;
    case 'SEMI_MONTHLY':
      result.setUTCDate(result.getUTCDate() + 15 * count);
      return result;
    case 'QUARTERLY':
      return addMonths(from, 3 * count);
    case 'MONTHLY':
    default:
      return addMonths(from, count);
  }
}

/**
 * Adds months, clamping the day to the target month's length.
 *
 * A loan disbursed on 31 January has February instalments due on the 28th, not
 * on 3 March. JavaScript's `setUTCMonth` rolls over into the next month, which
 * silently shifts every subsequent due date and, in a real system, makes the
 * borrower a day late from the second month onward.
 */
function addMonths(from: Date, months: number): Date {
  const year = from.getUTCFullYear();
  const month = from.getUTCMonth();
  const day = from.getUTCDate();

  const targetMonthStart = new Date(Date.UTC(year, month + months, 1));
  const daysInTargetMonth = new Date(
    Date.UTC(targetMonthStart.getUTCFullYear(), targetMonthStart.getUTCMonth() + 1, 0),
  ).getUTCDate();

  return new Date(
    Date.UTC(
      targetMonthStart.getUTCFullYear(),
      targetMonthStart.getUTCMonth(),
      Math.min(day, daysInTargetMonth),
      from.getUTCHours(),
      from.getUTCMinutes(),
      from.getUTCSeconds(),
    ),
  );
}

/**
 * Builds the amortisation schedule.
 *
 * Reducing balance: interest for a period is the opening balance times the
 * periodic rate, and principal is whatever is left of the instalment. Flat:
 * interest is the same in every period, being total interest divided evenly.
 *
 * In both cases the final period is computed backwards from the remaining
 * balance rather than forwards from the formula, which is what guarantees exact
 * closure.
 */
export function buildSchedule(input: AmortizationInput): AmortizationSchedule {
  const { principal, annualRate, periods, frequency, method, firstDueDate } = input;
  const rounding = input.rounding ?? RoundingMode.HALF_UP;
  const currency: CurrencyCode = principal.currency;

  if (periods <= 0) {
    throw new Error('A schedule requires at least one period.');
  }
  if (!principal.isPositive()) {
    throw new Error('A schedule requires a positive principal.');
  }

  const levelInstalmentExact = instalmentFor(method, principal.toDecimal(), annualRate, periods, frequency);
  const levelInstalment = Money.of(levelInstalmentExact.toFixed(4), currency).roundToCurrency(rounding);

  const ratePerPeriod = periodicRate(annualRate, frequency);

  // Flat interest is level across the term; distributing it with `allocate`
  // guarantees the per-period amounts sum to the total exactly.
  const flatInterestPerPeriod =
    method === 'FLAT'
      ? Money.of(
          flatInterestTotal(principal.toDecimal(), annualRate, periods, frequency).toFixed(4),
          currency,
        )
          .roundToCurrency(rounding)
          .allocate(Array.from({ length: periods }, () => 1))
      : null;

  const entries: ScheduleEntry[] = [];
  let balance = principal;
  let cumulativePrincipal = Money.zero(currency);
  let cumulativeInterest = Money.zero(currency);

  for (let period = 1; period <= periods; period += 1) {
    const isFinal = period === periods;
    const openingBalance = balance;

    let interest: Money;
    if (method === 'FLAT') {
      interest = flatInterestPerPeriod?.[period - 1] ?? Money.zero(currency);
    } else if (method === 'DISCOUNTED') {
      // Interest was taken up front; instalments are pure principal.
      interest = Money.zero(currency);
    } else {
      interest = Money.of(
        openingBalance.toDecimal().times(ratePerPeriod).toFixed(4),
        currency,
      ).roundToCurrency(rounding);
    }

    let principalPortion: Money;
    let instalment: Money;

    if (isFinal) {
      // Close on the actual remaining balance. Any residue accumulated by
      // per-period rounding lands here, visibly, instead of leaving the loan
      // with a non-zero closing balance.
      principalPortion = openingBalance;
      instalment = principalPortion.plus(interest);
    } else {
      principalPortion = levelInstalment.minus(interest);
      // Defensive guard against negative amortisation. None of the three current
      // instalment formulas can reach it — each covers its own interest by
      // construction — but a future interest method that got this wrong would
      // otherwise book a loan whose balance grows every month, and that must
      // fail loudly at pricing time rather than be discovered in servicing.
      if (principalPortion.isNegative()) {
        throw new Error(
          `Instalment ${levelInstalment.toString()} does not cover period ${period} interest ` +
            `${interest.toString()}; the loan would negatively amortise. Check the rate and term.`,
        );
      }
      instalment = levelInstalment;
    }

    balance = openingBalance.minus(principalPortion);
    cumulativePrincipal = cumulativePrincipal.plus(principalPortion);
    cumulativeInterest = cumulativeInterest.plus(interest);

    entries.push({
      periodNumber: period,
      dueDate: period === 1 ? firstDueDate : addPeriod(firstDueDate, frequency, period - 1),
      openingBalance,
      instalment,
      principal: principalPortion,
      interest,
      closingBalance: balance,
      cumulativePrincipal,
      cumulativeInterest,
    });
  }

  const totalInterest = sumMoney(
    entries.map((entry) => entry.interest),
    currency,
  );
  const totalRepayable = sumMoney(
    entries.map((entry) => entry.instalment),
    currency,
  );

  return {
    entries,
    principal,
    totalInterest,
    totalRepayable,
    levelInstalment,
    finalInstalment: entries[entries.length - 1]?.instalment ?? levelInstalment,
  };
}

/**
 * Checks the invariants a schedule must satisfy.
 *
 * Exported rather than kept private to the tests: it is cheap, and running it
 * before persisting a schedule turns a pricing bug into a refused booking rather
 * than a loan account that can never be closed.
 */
export function verifyScheduleIntegrity(schedule: AmortizationSchedule): string[] {
  const problems: string[] = [];
  const { entries, principal, currency } = { ...schedule, currency: schedule.principal.currency };

  if (entries.length === 0) {
    return ['Schedule has no entries.'];
  }

  const last = entries[entries.length - 1] as ScheduleEntry;
  if (!last.closingBalance.isZero()) {
    problems.push(`Final closing balance is ${last.closingBalance.toString()}, expected zero.`);
  }

  const principalSum = sumMoney(
    entries.map((entry) => entry.principal),
    currency,
  );
  if (!principalSum.equals(principal)) {
    problems.push(
      `Principal components sum to ${principalSum.toString()}, expected ${principal.toString()}.`,
    );
  }

  for (const entry of entries) {
    if (entry.closingBalance.isNegative()) {
      problems.push(`Period ${entry.periodNumber} closes with a negative balance.`);
    }
    if (!entry.instalment.equals(entry.principal.plus(entry.interest))) {
      problems.push(
        `Period ${entry.periodNumber}: instalment does not equal principal plus interest.`,
      );
    }
  }

  return problems;
}
