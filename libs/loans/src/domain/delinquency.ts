import { Money } from '@los/shared';

/**
 * Ageing and late-charge rules.
 *
 * Pure, so the arithmetic that decides whether a borrower is in arrears — and
 * by how much — can be exercised without a database and without waiting for a
 * date to pass. Delinquency drives provisioning, collections workload and what
 * a customer is told about their own account, and all three are wrong together
 * if this is wrong.
 */

/** One unsettled instalment, as the ageing rules see it. */
export interface OutstandingPeriod {
  scheduleEntryId: string;
  periodNumber: number;
  dueDate: Date;
  instalment: Money;
  /** Still owed on this period: instalment less what has been paid against it. */
  outstanding: Money;
  /** Penalty already charged against this period, from the ledger. */
  penaltyCharged: Money;
}

export interface DelinquencyPolicy {
  /** Days after the due date before a period counts as late at all. */
  gracePeriodDays: number;
  /** Days after the due date before a late charge may be raised. */
  penaltyGraceDays: number;
  /** Decimal rate applied once per overdue instalment, or null for none. */
  latePenaltyRate: string | null;
}

export interface DelinquencyAssessment {
  /** Days past due of the *oldest* unsettled period, or 0 if none is late. */
  daysPastDue: number;
  /** The oldest period still owed past grace, which is what ageing measures from. */
  oldestOverduePeriod: number | null;
  /** Total still owed across every period already due. */
  amountOverdue: Money;
  /** Charges to raise now. Empty when nothing is newly chargeable. */
  penalties: { scheduleEntryId: string; periodNumber: number; amount: Money }[];
  bucket: DelinquencyBucket;
}

/**
 * Standard ageing buckets.
 *
 * Named rather than computed at the call site so that a report, a collections
 * queue and a provisioning run cannot each draw the boundaries differently.
 */
export type DelinquencyBucket =
  | 'CURRENT'
  | 'DPD_1_30'
  | 'DPD_31_60'
  | 'DPD_61_90'
  | 'DPD_91_180'
  | 'DPD_180_PLUS';

export function bucketFor(daysPastDue: number): DelinquencyBucket {
  if (daysPastDue <= 0) return 'CURRENT';
  if (daysPastDue <= 30) return 'DPD_1_30';
  if (daysPastDue <= 60) return 'DPD_31_60';
  if (daysPastDue <= 90) return 'DPD_61_90';
  if (daysPastDue <= 180) return 'DPD_91_180';
  return 'DPD_180_PLUS';
}

/** Whole days between two dates, counted on the date alone. */
export function daysBetween(from: Date, to: Date): number {
  // Compared at UTC midnight so a loan does not age by a day because the job
  // ran at 23:00 instead of 09:00 — the due date is a date, not an instant.
  const startOfDay = (date: Date) =>
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

  return Math.floor((startOfDay(to) - startOfDay(from)) / 86_400_000);
}

/**
 * Assesses a loan's arrears as at `asOf`.
 *
 * Days past due measures from the **oldest** unsettled period, not the most
 * recent. A borrower three instalments behind is 90 days delinquent, not 30 —
 * measuring from the newest would reset the clock every time another instalment
 * fell due, and an account could stay in the mildest bucket forever while
 * falling further behind.
 *
 * The grace period suppresses the *status*, not the arithmetic: a period one day
 * past its due date inside a five-day grace is not yet delinquent, but the
 * amount is still overdue and still shown.
 */
export function assessDelinquency(
  periods: readonly OutstandingPeriod[],
  policy: DelinquencyPolicy,
  asOf: Date,
  currency: 'PHP',
): DelinquencyAssessment {
  let oldestOverduePeriod: number | null = null;
  let daysPastDue = 0;
  let amountOverdue = Money.zero(currency);
  const penalties: DelinquencyAssessment['penalties'] = [];

  for (const period of periods) {
    if (!period.outstanding.isPositive()) continue;

    const age = daysBetween(period.dueDate, asOf);
    if (age <= 0) continue;

    amountOverdue = amountOverdue.plus(period.outstanding);

    if (age > policy.gracePeriodDays && age > daysPastDue) {
      daysPastDue = age;
      oldestOverduePeriod = period.periodNumber;
    }

    // Charged once per period, and only once: a period that already carries a
    // late charge is not charged again on tomorrow's run. Without this the job
    // would add a penalty every night it ran, which is both wrong and
    // impossible to unwind cleanly once a borrower has paid.
    if (
      policy.latePenaltyRate !== null &&
      age > policy.penaltyGraceDays &&
      period.penaltyCharged.isZero()
    ) {
      const amount = period.instalment.times(policy.latePenaltyRate);
      if (amount.isPositive()) {
        penalties.push({
          scheduleEntryId: period.scheduleEntryId,
          periodNumber: period.periodNumber,
          amount,
        });
      }
    }
  }

  return {
    daysPastDue,
    oldestOverduePeriod,
    amountOverdue,
    penalties,
    bucket: bucketFor(daysPastDue),
  };
}

/** One period's interest that the ledger has not yet raised. */
export interface AccrualDue {
  scheduleEntryId: string;
  periodNumber: number;
  dueDate: Date;
  /** Interest the schedule says this period owes. */
  scheduled: Money;
  /** Interest the ledger has already accrued against it. */
  accrued: Money;
}

/**
 * Which periods need interest accruing, as at `asOf`.
 *
 * Only periods that have actually fallen due. Accruing the whole schedule up
 * front would put every future instalment's interest into today's balance and
 * tell a borrower one month into a two-year loan that they owe all of it.
 *
 * The shortfall is what is missing, not the full amount — so this agrees with
 * the payment path, which raises a period's interest early when a payment
 * settles it. Whichever runs first, the total accrued is the same.
 */
export function accrualsDue(
  periods: readonly AccrualDue[],
  asOf: Date,
): { scheduleEntryId: string; periodNumber: number; amount: Money }[] {
  const due: { scheduleEntryId: string; periodNumber: number; amount: Money }[] = [];

  for (const period of periods) {
    if (daysBetween(period.dueDate, asOf) < 0) continue;

    const shortfall = period.scheduled.minus(period.accrued);
    if (!shortfall.isPositive()) continue;

    due.push({
      scheduleEntryId: period.scheduleEntryId,
      periodNumber: period.periodNumber,
      amount: shortfall,
    });
  }

  return due;
}
