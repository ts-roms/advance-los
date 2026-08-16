import { Money, type CurrencyCode } from '@los/shared';

/**
 * Ledger arithmetic.
 *
 * Balances are computed from entries here rather than read from a column. The
 * cached figures on `loan_account` exist so a list view need not replay a
 * thousand rows; this module is what they must agree with, and what a
 * reconciliation job recomputes.
 */

export const LedgerEntryType = {
  DISBURSEMENT: 'DISBURSEMENT',
  PRINCIPAL_PAYMENT: 'PRINCIPAL_PAYMENT',
  INTEREST_PAYMENT: 'INTEREST_PAYMENT',
  FEE_CHARGE: 'FEE_CHARGE',
  FEE_PAYMENT: 'FEE_PAYMENT',
  PENALTY_CHARGE: 'PENALTY_CHARGE',
  PENALTY_PAYMENT: 'PENALTY_PAYMENT',
  PENALTY_WAIVER: 'PENALTY_WAIVER',
  INTEREST_ACCRUAL: 'INTEREST_ACCRUAL',
  WRITE_OFF: 'WRITE_OFF',
  REVERSAL: 'REVERSAL',
  ADJUSTMENT: 'ADJUSTMENT',
} as const;
export type LedgerEntryType = (typeof LedgerEntryType)[keyof typeof LedgerEntryType];

export type LedgerDirection = 'DEBIT' | 'CREDIT';

/**
 * Which direction each entry type moves the borrower's obligation.
 *
 * Held as a table rather than decided at each call site. Getting a sign wrong is
 * the classic ledger defect, and one lookup that every posting path shares is
 * far easier to keep right than a `direction:` argument passed by hand in
 * fourteen places.
 *
 * DEBIT increases what is owed; CREDIT reduces it.
 */
export const ENTRY_DIRECTION: Readonly<Record<LedgerEntryType, LedgerDirection>> = {
  // Money out to the borrower creates the debt.
  DISBURSEMENT: 'DEBIT',
  FEE_CHARGE: 'DEBIT',
  PENALTY_CHARGE: 'DEBIT',
  INTEREST_ACCRUAL: 'DEBIT',
  ADJUSTMENT: 'DEBIT',

  // Money in, or relief granted, reduces it.
  PRINCIPAL_PAYMENT: 'CREDIT',
  INTEREST_PAYMENT: 'CREDIT',
  FEE_PAYMENT: 'CREDIT',
  PENALTY_PAYMENT: 'CREDIT',
  PENALTY_WAIVER: 'CREDIT',
  WRITE_OFF: 'CREDIT',

  // A reversal's direction is the opposite of what it reverses, so it is
  // supplied explicitly rather than looked up. The value here is a safe default
  // only.
  REVERSAL: 'CREDIT',
};

export interface LedgerEntryInput {
  type: LedgerEntryType;
  amount: Money;
  effectiveDate: Date;
  sourceType: string;
  sourceId?: string | null;
  scheduleEntryId?: string | null;
  reversesEntryId?: string | null;
  description?: string | null;
  direction?: LedgerDirection;
}

export interface PostedLedgerEntry {
  sequenceNumber: number;
  type: LedgerEntryType;
  direction: LedgerDirection;
  amount: Money;
  balanceAfter: Money;
  effectiveDate: Date;
  sourceType: string;
  sourceId: string | null;
  scheduleEntryId: string | null;
  reversesEntryId: string | null;
  description: string | null;
}

export class LedgerError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'LedgerError';
  }
}

/**
 * Prepares an entry for posting: assigns its sequence, direction and the
 * running balance after it.
 *
 * Pure. The caller persists the result inside a transaction that also advances
 * the account's cached balances, so the two cannot diverge.
 */
export function prepareEntry(input: {
  entry: LedgerEntryInput;
  previousSequence: number;
  currentBalance: Money;
}): PostedLedgerEntry {
  const { entry, previousSequence, currentBalance } = input;

  if (!entry.amount.isPositive()) {
    // Direction carries the sign; the amount is always a magnitude. A negative
    // amount would mean the opposite of what every query assumes, and the
    // database rejects it too.
    throw new LedgerError(
      'NON_POSITIVE_AMOUNT',
      `A ledger entry amount must be positive, received ${entry.amount.toString()}.`,
    );
  }

  if (entry.amount.currency !== currentBalance.currency) {
    throw new LedgerError(
      'CURRENCY_MISMATCH',
      `Cannot post ${entry.amount.currency} to a ${currentBalance.currency} account.`,
    );
  }

  if (entry.type === LedgerEntryType.REVERSAL && !entry.reversesEntryId) {
    throw new LedgerError(
      'REVERSAL_WITHOUT_TARGET',
      'A reversal must name the entry it reverses.',
    );
  }

  const direction = entry.direction ?? ENTRY_DIRECTION[entry.type];

  const balanceAfter =
    direction === 'DEBIT'
      ? currentBalance.plus(entry.amount)
      : currentBalance.minus(entry.amount);

  return {
    sequenceNumber: previousSequence + 1,
    type: entry.type,
    direction,
    amount: entry.amount,
    balanceAfter,
    effectiveDate: entry.effectiveDate,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId ?? null,
    scheduleEntryId: entry.scheduleEntryId ?? null,
    reversesEntryId: entry.reversesEntryId ?? null,
    description: entry.description ?? null,
  };
}

export interface LedgerLine {
  type: LedgerEntryType;
  direction: LedgerDirection;
  amount: Money;
  /**
   * For a REVERSAL, the type of the entry it undoes.
   *
   * Required for the reversal to be counted at all: a reversal is the negation
   * of something specific, and without knowing what, there is no bucket it
   * belongs in. Callers resolve it from `reversesEntryId` against the entries
   * they have already loaded.
   */
  reverses?: LedgerEntryType | null;
}

export interface DerivedBalances {
  principalBalance: Money;
  interestBalance: Money;
  feeBalance: Money;
  penaltyBalance: Money;
  totalPaid: Money;
  /** Everything the borrower currently owes. */
  totalOutstanding: Money;
}

/**
 * Recomputes every balance from the ledger.
 *
 * This is the authority. The columns on `loan_account` are a cache of exactly
 * this calculation, and a reconciliation job compares the two — so a drift
 * caused by a missed update is detectable rather than silently wrong.
 */
export function deriveBalances(lines: readonly LedgerLine[], currency: CurrencyCode): DerivedBalances {
  /**
   * What a line counts *as*, and which way it moves.
   *
   * A REVERSAL is not its own kind of money — it is the negation of the entry
   * it undoes, so it belongs in that entry's bucket, moving the other way. Its
   * `direction` already says which way; using it here is what makes the sign
   * correct without a second table of rules to keep in step.
   *
   * A REVERSAL that does not say what it reverses contributes nothing rather
   * than landing in an arbitrary bucket. `prepareEntry` refuses to build one,
   * so this only covers rows written before that rule existed.
   */
  const classify = (line: LedgerLine): { type: LedgerEntryType; sign: 1 | -1 } | null => {
    const type = line.type === LedgerEntryType.REVERSAL ? line.reverses : line.type;
    if (!type) return null;
    return { type, sign: line.direction === 'DEBIT' ? 1 : -1 };
  };

  /**
   * Sums a bucket, taking each line's direction as its sign.
   *
   * Direction is load-bearing rather than decorative: DEBIT increases what the
   * borrower owes and CREDIT reduces it, which is exactly what the column has
   * always documented. Encoding the same fact a second time as increase/decrease
   * lists meant a reversal — the one entry whose direction is the opposite of
   * its type's usual one — was silently counted the wrong way.
   */
  const bucket = (types: readonly LedgerEntryType[]): Money =>
    lines.reduce((total, line) => {
      const classified = classify(line);
      if (!classified || !types.includes(classified.type)) return total;
      return classified.sign === 1 ? total.plus(line.amount) : total.minus(line.amount);
    }, Money.zero(currency));

  const principalBalance = bucket([
    LedgerEntryType.DISBURSEMENT,
    LedgerEntryType.PRINCIPAL_PAYMENT,
    LedgerEntryType.WRITE_OFF,
  ]);

  const interestBalance = bucket([
    LedgerEntryType.INTEREST_ACCRUAL,
    LedgerEntryType.INTEREST_PAYMENT,
  ]);

  const feeBalance = bucket([LedgerEntryType.FEE_CHARGE, LedgerEntryType.FEE_PAYMENT]);

  const penaltyBalance = bucket([
    LedgerEntryType.PENALTY_CHARGE,
    LedgerEntryType.PENALTY_PAYMENT,
    LedgerEntryType.PENALTY_WAIVER,
  ]);

  // Only actual receipts. A waiver or a write-off reduces what is owed without
  // any money arriving, and counting either here would overstate collections.
  // A reversed receipt subtracts, because the money did not arrive after all.
  const RECEIPTS: readonly LedgerEntryType[] = [
    LedgerEntryType.PRINCIPAL_PAYMENT,
    LedgerEntryType.INTEREST_PAYMENT,
    LedgerEntryType.FEE_PAYMENT,
    LedgerEntryType.PENALTY_PAYMENT,
  ];

  const totalPaid = lines.reduce((total, line) => {
    const classified = classify(line);
    if (!classified || !RECEIPTS.includes(classified.type)) return total;
    // Inverted against the balance buckets: a receipt is a CREDIT and *adds* to
    // what has been collected, while it *reduces* what is owed.
    return classified.sign === -1 ? total.plus(line.amount) : total.minus(line.amount);
  }, Money.zero(currency));

  return {
    principalBalance,
    interestBalance,
    feeBalance,
    penaltyBalance,
    totalPaid,
    totalOutstanding: principalBalance
      .plus(interestBalance)
      .plus(feeBalance)
      .plus(penaltyBalance),
  };
}

/**
 * The order a payment is applied in.
 *
 * Penalties, then fees, then interest, then principal — the conventional
 * waterfall in consumer lending, and the one that matters to a borrower: money
 * applied to principal first would quietly leave penalties accruing.
 *
 * Making the order explicit and testable is the point. An implicit order buried
 * in a payment handler is impossible to audit and easy to change by accident.
 */
export const PAYMENT_ALLOCATION_ORDER = [
  LedgerEntryType.PENALTY_PAYMENT,
  LedgerEntryType.FEE_PAYMENT,
  LedgerEntryType.INTEREST_PAYMENT,
  LedgerEntryType.PRINCIPAL_PAYMENT,
] as const;

export interface AllocationBucket {
  type: (typeof PAYMENT_ALLOCATION_ORDER)[number];
  due: Money;
}

export interface Allocation {
  type: (typeof PAYMENT_ALLOCATION_ORDER)[number];
  applied: Money;
}

export interface AllocationResult {
  allocations: Allocation[];
  /** Money left after every bucket is satisfied — an advance payment. */
  unapplied: Money;
}

/**
 * Splits a payment across the buckets in waterfall order.
 *
 * Never allocates more than is due to a bucket, and never more than remains of
 * the payment. Anything left over is returned as `unapplied` rather than being
 * forced somewhere — an overpayment is a real event (early settlement, a
 * rounding surplus) and the servicing layer decides what to do with it.
 */
export function allocatePayment(
  payment: Money,
  buckets: readonly AllocationBucket[],
): AllocationResult {
  const currency = payment.currency;
  let remaining = payment;
  const allocations: Allocation[] = [];

  for (const type of PAYMENT_ALLOCATION_ORDER) {
    const bucket = buckets.find((candidate) => candidate.type === type);
    if (!bucket || !bucket.due.isPositive() || !remaining.isPositive()) {
      continue;
    }

    const applied = remaining.lessThan(bucket.due) ? remaining : bucket.due;
    allocations.push({ type, applied });
    remaining = remaining.minus(applied);
  }

  return { allocations, unapplied: remaining.isPositive() ? remaining : Money.zero(currency) };
}

/** What one instalment period still owes. */
export interface PeriodDue {
  scheduleEntryId: string;
  periodNumber: number;
  penalty: Money;
  interest: Money;
  principal: Money;
}

/** Charges raised against the account rather than against any one period. */
export interface AccountCharges {
  fees: Money;
  penalties: Money;
}

export interface PeriodAllocation {
  /** Null for the account-level charges, which belong to no period. */
  scheduleEntryId: string | null;
  periodNumber: number | null;
  allocations: Allocation[];
}

export interface PeriodAllocationResult {
  byPeriod: PeriodAllocation[];
  unapplied: Money;
}

/**
 * Splits a payment across instalment periods, oldest first.
 *
 * Two rules, in this order:
 *
 *   1. Account-level penalties and fees come off the top. They are not tied to a
 *      period, and leaving them behind an arrear would let them compound while
 *      the borrower believes they are paying down the loan.
 *   2. Then period by period in schedule order, applying the waterfall *within*
 *      each period before moving to the next.
 *
 * Settling the oldest instalment completely before touching the next is what
 * makes arrears clear in a predictable order. The alternative — sweeping all
 * interest across every period before any principal — would keep every period
 * partially unpaid, so nothing would ever settle and delinquency ageing would
 * have no oldest-unpaid period to measure from.
 *
 * `periods` must already be in schedule order; this function does not sort, so
 * the caller's ordering is auditable at the call site.
 */
export function allocateAcrossPeriods(
  payment: Money,
  periods: readonly PeriodDue[],
  charges: AccountCharges,
): PeriodAllocationResult {
  const currency = payment.currency;
  let remaining = payment;
  const byPeriod: PeriodAllocation[] = [];

  const accountLevel = allocatePayment(remaining, [
    { type: LedgerEntryType.PENALTY_PAYMENT, due: charges.penalties },
    { type: LedgerEntryType.FEE_PAYMENT, due: charges.fees },
  ]);

  if (accountLevel.allocations.length > 0) {
    byPeriod.push({
      scheduleEntryId: null,
      periodNumber: null,
      allocations: accountLevel.allocations,
    });
  }
  remaining = accountLevel.unapplied;

  for (const period of periods) {
    if (!remaining.isPositive()) break;

    const result = allocatePayment(remaining, [
      { type: LedgerEntryType.PENALTY_PAYMENT, due: period.penalty },
      { type: LedgerEntryType.INTEREST_PAYMENT, due: period.interest },
      { type: LedgerEntryType.PRINCIPAL_PAYMENT, due: period.principal },
    ]);

    if (result.allocations.length > 0) {
      byPeriod.push({
        scheduleEntryId: period.scheduleEntryId,
        periodNumber: period.periodNumber,
        allocations: result.allocations,
      });
    }

    remaining = result.unapplied;
  }

  return { byPeriod, unapplied: remaining.isPositive() ? remaining : Money.zero(currency) };
}
