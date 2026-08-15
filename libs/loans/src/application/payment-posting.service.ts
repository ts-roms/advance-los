import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ApiErrorCode, Money, sumMoney } from '@los/shared';
// Posting a payment writes the receipt, its ledger entries, the schedule rows it
// settles and the account's cached balances in one transaction — the same
// documented debt as booking, and for the same reason: any partial write here is
// a discrepancy in someone's loan balance.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';
import {
  ENTRY_DIRECTION,
  LedgerEntryType,
  allocateAcrossPeriods,
  deriveBalances,
  prepareEntry,
  type LedgerLine,
  type PeriodDue,
} from '../domain/ledger';

/** Ledger types that reduce a period's interest, principal or penalty. */
const SCHEDULE_COLUMN: Partial<Record<LedgerEntryType, 'interestPaid' | 'principalPaid' | 'penaltyPaid'>> =
  {
    [LedgerEntryType.INTEREST_PAYMENT]: 'interestPaid',
    [LedgerEntryType.PRINCIPAL_PAYMENT]: 'principalPaid',
    [LedgerEntryType.PENALTY_PAYMENT]: 'penaltyPaid',
  };

/**
 * Receiving money against a loan.
 *
 * The receipt records that money arrived; the ledger records where it went. They
 * are written together, and the ledger is the authority — `payment.appliedAmount`
 * is a convenience for listing receipts, not a second version of the truth.
 *
 * Posting is idempotent on the caller's key. Crediting a borrower twice for one
 * payment is less visible than paying one twice, and therefore more likely to
 * survive to production.
 */
@Injectable()
export class PaymentPostingService {
  private readonly logger = new Logger(PaymentPostingService.name);

  constructor(private readonly prisma: PrismaService) {}

  async post(
    loanAccountId: string,
    input: {
      idempotencyKey: string;
      amount: string;
      method: string;
      receivedAt?: Date | null;
      externalReference?: string | null;
      staffId: string;
      correlationId?: string | null;
    },
  ) {
    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });

    if (existing) {
      if (existing.loanAccountId !== loanAccountId) {
        // The same key against a different loan is a caller bug, not a retry.
        // Replaying it would report someone else's receipt as this loan's.
        throw new ConflictException({
          code: ApiErrorCode.CONFLICT,
          message: 'That idempotency key was used for a different loan.',
        });
      }
      return this.present(existing, { replayed: true });
    }

    const account = await this.prisma.loanAccount.findUnique({
      where: { id: loanAccountId },
      include: {
        schedule: { orderBy: { periodNumber: 'asc' } },
        ledgerEntries: { orderBy: { sequenceNumber: 'asc' } },
      },
    });

    if (!account) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Loan account not found.',
      });
    }

    if (account.status === 'PENDING_DISBURSEMENT') {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: 'This loan has not been disbursed; there is nothing to repay.',
      });
    }

    const currency = account.currency as 'PHP';
    const amount = Money.of(input.amount, currency);

    if (!amount.isPositive()) {
      throw new ConflictException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'A payment must be greater than zero.',
      });
    }

    const receivedAt = input.receivedAt ?? new Date();

    // Balances are replayed from the ledger rather than read from the cached
    // columns. The cache is a convenience for listing; posting money against a
    // stale number is how balances drift.
    const balances = deriveBalances(
      account.ledgerEntries.map(
        (entry): LedgerLine => ({
          type: entry.type as LedgerEntryType,
          direction: entry.direction as 'DEBIT' | 'CREDIT',
          amount: Money.of(String(entry.amount), currency),
        }),
      ),
      currency,
    );

    const periods: PeriodDue[] = account.schedule
      .filter((entry) => !entry.isSettled)
      .map((entry) => ({
        scheduleEntryId: entry.id,
        periodNumber: entry.periodNumber,
        penalty: Money.of(String(entry.penaltyCharged), currency).minus(
          Money.of(String(entry.penaltyPaid), currency),
        ),
        interest: Money.of(String(entry.interest), currency).minus(
          Money.of(String(entry.interestPaid), currency),
        ),
        principal: Money.of(String(entry.principal), currency).minus(
          Money.of(String(entry.principalPaid), currency),
        ),
      }));

    // Account-level fees are the only charges not tied to a period. Penalties
    // are carried on the schedule rows they arose from, so passing the account
    // penalty balance here as well would apply the same debt twice.
    const result = allocateAcrossPeriods(amount, periods, {
      fees: balances.feeBalance,
      penalties: Money.zero(currency),
    });

    const applied = sumMoney(
      result.byPeriod.flatMap((period) => period.allocations.map((a) => a.applied)),
      currency,
    );

    // What the ledger has already raised as owed, per period. A payment can only
    // settle a debt the ledger carries: the schedule says what each period will
    // owe, the ledger says what it owes *now*.
    const raised = {
      interest: new Map<string, Money>(),
      penalty: new Map<string, Money>(),
    };

    for (const entry of account.ledgerEntries) {
      if (!entry.scheduleEntryId) continue;
      const bucket =
        entry.type === 'INTEREST_ACCRUAL'
          ? raised.interest
          : entry.type === 'PENALTY_CHARGE'
            ? raised.penalty
            : null;
      if (!bucket) continue;

      const previous = bucket.get(entry.scheduleEntryId) ?? Money.zero(currency);
      bucket.set(entry.scheduleEntryId, previous.plus(Money.of(String(entry.amount), currency)));
    }

    const paidSoFar = new Map(
      account.schedule.map((row) => [
        row.id,
        {
          interest: Money.of(String(row.interestPaid), currency),
          penalty: Money.of(String(row.penaltyPaid), currency),
        },
      ]),
    );

    let balance = balances.totalOutstanding;
    let sequence = account.ledgerEntries.at(-1)?.sequenceNumber ?? 0;
    const charged: { type: LedgerEntryType; amount: Money }[] = [];

    return this.prisma.transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ nextval: bigint }[]>`
        SELECT nextval('receipt_number_seq') AS nextval
      `;
      const next = rows[0]?.nextval;
      if (next === undefined) {
        throw new Error('Could not obtain a receipt number.');
      }

      const payment = await tx.payment.create({
        data: {
          receiptNumber: `OR-${receivedAt.getUTCFullYear()}-${String(Number(next)).padStart(6, '0')}`,
          loanAccountId,
          status: 'POSTED',
          method: input.method as never,
          amount: amount.toString(),
          currency: account.currency,
          appliedAmount: applied.toString(),
          unappliedAmount: result.unapplied.toString(),
          receivedAt,
          externalReference: input.externalReference ?? null,
          idempotencyKey: input.idempotencyKey,
          postedByStaffId: input.staffId,
          correlationId: input.correlationId ?? null,
        },
      });

      let lastEntryId: string | null = account.balancesAsOfEntryId;
      const settledPeriods: number[] = [];

      /** Posts one entry, advancing the account's sequence and running balance. */
      const post = async (
        type: LedgerEntryType,
        amount: Money,
        scheduleEntryId: string | null,
        sourceType: string,
        description: string,
      ) => {
        const entry = prepareEntry({
          entry: {
            type,
            amount,
            effectiveDate: receivedAt,
            sourceType,
            sourceId: payment.id,
            scheduleEntryId,
            description,
          },
          previousSequence: sequence,
          currentBalance: balance,
        });

        const posted = await tx.ledgerEntry.create({
          data: {
            loanAccountId,
            sequenceNumber: entry.sequenceNumber,
            type: entry.type as never,
            direction: entry.direction,
            amount: entry.amount.toString(),
            currency: account.currency,
            balanceAfter: entry.balanceAfter.toString(),
            effectiveDate: entry.effectiveDate,
            sourceType: entry.sourceType,
            sourceId: entry.sourceId,
            scheduleEntryId: entry.scheduleEntryId,
            description: entry.description,
            postedByStaffId: input.staffId,
            correlationId: input.correlationId ?? null,
          },
        });

        sequence = entry.sequenceNumber;
        balance = entry.balanceAfter;
        lastEntryId = posted.id;
      };

      for (const period of result.byPeriod) {
        for (const allocation of period.allocations) {
          // A payment cannot settle interest the ledger has not accrued, or a
          // penalty it has not charged — that would leave the balance negative,
          // which the database rejects and rightly so. So raise the debt first.
          //
          // On a loan being repaid on time this is where the period's interest
          // enters the ledger at all. The nightly accrual run raises the same
          // amount against the same period for loans that are *not* paid, and
          // both paths are guarded by what has already been raised, so they
          // agree rather than double-count.
          if (period.scheduleEntryId) {
            const shortfall = this.shortfall(
              allocation.type,
              allocation.applied,
              raised,
              paidSoFar,
              period.scheduleEntryId,
              currency,
            );

            if (shortfall) {
              await post(
                shortfall.type,
                shortfall.amount,
                period.scheduleEntryId,
                shortfall.type === LedgerEntryType.INTEREST_ACCRUAL ? 'ACCRUAL' : 'PENALTY',
                `Period ${period.periodNumber} raised on settlement`,
              );
              charged.push(shortfall);
            }
          }

          await post(
            allocation.type,
            allocation.applied,
            period.scheduleEntryId,
            'PAYMENT',
            `${payment.receiptNumber}${
              period.periodNumber === null ? '' : ` — period ${period.periodNumber}`
            }`,
          );
        }

        if (period.scheduleEntryId) {
          await this.applyToSchedule(tx, period.scheduleEntryId, period.allocations, currency, {
            onSettled: () => {
              if (period.periodNumber !== null) settledPeriods.push(period.periodNumber);
            },
          });
        }
      }

      const after = deriveBalances(
        [
          ...account.ledgerEntries.map(
            (entry): LedgerLine => ({
              type: entry.type as LedgerEntryType,
              direction: entry.direction as 'DEBIT' | 'CREDIT',
              amount: Money.of(String(entry.amount), currency),
            }),
          ),
          ...charged.map(
            (line): LedgerLine => ({
              type: line.type,
              direction: ENTRY_DIRECTION[line.type],
              amount: line.amount,
            }),
          ),
          ...result.byPeriod.flatMap((period) =>
            period.allocations.map(
              (allocation): LedgerLine => ({
                type: allocation.type,
                direction: ENTRY_DIRECTION[allocation.type],
                amount: allocation.applied,
              }),
            ),
          ),
        ],
        currency,
      );

      const settled = after.totalOutstanding.isZero();

      await tx.loanAccount.update({
        where: { id: loanAccountId },
        data: {
          principalBalance: after.principalBalance.toString(),
          interestBalance: after.interestBalance.toString(),
          feeBalance: after.feeBalance.toString(),
          penaltyBalance: after.penaltyBalance.toString(),
          totalPaid: after.totalPaid.toString(),
          balancesAsOfEntryId: lastEntryId,
          lastPaymentAt: new Date(),
          // Closing on a zero balance rather than on the last period being
          // reached: an early settlement closes the loan even though periods
          // remain in the schedule.
          ...(settled ? { status: 'CLOSED' as const, closedAt: new Date(), daysPastDue: 0 } : {}),
        },
      });

      this.logger.log(
        `${payment.receiptNumber}: applied ${applied.toString()} of ${amount.toString()} ` +
          `${account.currency} to ${account.loanNumber}` +
          (settledPeriods.length ? `, settling period(s) ${settledPeriods.join(', ')}` : ''),
      );

      return {
        ...this.present(payment, { replayed: false }),
        allocations: result.byPeriod.flatMap((period) =>
          period.allocations.map((allocation) => ({
            periodNumber: period.periodNumber,
            type: allocation.type,
            amount: allocation.applied.toString(),
          })),
        ),
        balances: {
          principal: after.principalBalance.toString(),
          interest: after.interestBalance.toString(),
          fees: after.feeBalance.toString(),
          penalties: after.penaltyBalance.toString(),
          totalOutstanding: after.totalOutstanding.toString(),
        },
        loanStatus: settled ? 'CLOSED' : account.status,
      };
    });
  }

  /**
   * How much of a charge must be raised before this allocation can settle it.
   *
   * Returns null when the ledger already carries enough — the ordinary case for
   * a penalty, which the delinquency run charges when it arises, and for a
   * second payment against a period whose interest is already accrued.
   *
   * The maps are mutated so that two allocations against the same period inside
   * one payment do not each raise the full amount.
   */
  private shortfall(
    type: LedgerEntryType,
    applied: Money,
    raised: { interest: Map<string, Money>; penalty: Map<string, Money> },
    paidSoFar: Map<string, { interest: Money; penalty: Money }>,
    scheduleEntryId: string,
    currency: 'PHP',
  ): { type: LedgerEntryType; amount: Money } | null {
    const zero = Money.zero(currency);
    const paid = paidSoFar.get(scheduleEntryId) ?? { interest: zero, penalty: zero };

    const config =
      type === LedgerEntryType.INTEREST_PAYMENT
        ? { book: raised.interest, already: paid.interest, charge: LedgerEntryType.INTEREST_ACCRUAL }
        : type === LedgerEntryType.PENALTY_PAYMENT
          ? { book: raised.penalty, already: paid.penalty, charge: LedgerEntryType.PENALTY_CHARGE }
          : null;

    if (!config) return null;

    const outstanding = (config.book.get(scheduleEntryId) ?? zero).minus(config.already);
    if (!applied.greaterThan(outstanding)) return null;

    const amount = applied.minus(outstanding);
    config.book.set(scheduleEntryId, (config.book.get(scheduleEntryId) ?? zero).plus(amount));

    return { type: config.charge, amount };
  }

  /** Credits the period's paid columns and settles it once nothing is left. */
  private async applyToSchedule(
    tx: Parameters<Parameters<PrismaService['transaction']>[0]>[0],
    scheduleEntryId: string,
    allocations: readonly { type: LedgerEntryType; applied: Money }[],
    currency: 'PHP',
    hooks: { onSettled: () => void },
  ) {
    const row = await tx.scheduleEntry.findUniqueOrThrow({ where: { id: scheduleEntryId } });

    const increments = { principalPaid: '0', interestPaid: '0', penaltyPaid: '0' };
    for (const allocation of allocations) {
      const column = SCHEDULE_COLUMN[allocation.type];
      if (!column) continue;
      increments[column] = Money.of(increments[column], currency)
        .plus(allocation.applied)
        .toString();
    }

    const principalPaid = Money.of(String(row.principalPaid), currency).plus(
      Money.of(increments.principalPaid, currency),
    );
    const interestPaid = Money.of(String(row.interestPaid), currency).plus(
      Money.of(increments.interestPaid, currency),
    );
    const penaltyPaid = Money.of(String(row.penaltyPaid), currency).plus(
      Money.of(increments.penaltyPaid, currency),
    );

    const isSettled =
      !Money.of(String(row.principal), currency).greaterThan(principalPaid) &&
      !Money.of(String(row.interest), currency).greaterThan(interestPaid) &&
      !Money.of(String(row.penaltyCharged), currency).greaterThan(penaltyPaid);

    if (isSettled) hooks.onSettled();

    await tx.scheduleEntry.update({
      where: { id: scheduleEntryId },
      data: {
        principalPaid: principalPaid.toString(),
        interestPaid: interestPaid.toString(),
        penaltyPaid: penaltyPaid.toString(),
        isSettled,
        settledAt: isSettled ? new Date() : null,
      },
    });
  }

  async list(loanAccountId: string) {
    const payments = await this.prisma.payment.findMany({
      where: { loanAccountId },
      orderBy: { receivedAt: 'desc' },
    });

    return payments.map((payment) => this.present(payment, { replayed: false }));
  }

  private present(payment: Record<string, unknown>, meta: { replayed: boolean }) {
    return {
      id: String(payment['id']),
      receiptNumber: String(payment['receiptNumber']),
      status: String(payment['status']),
      method: String(payment['method']),
      amount: String(payment['amount']),
      appliedAmount: String(payment['appliedAmount']),
      unappliedAmount: String(payment['unappliedAmount']),
      currency: String(payment['currency']),
      receivedAt: (payment['receivedAt'] as Date).toISOString().slice(0, 10),
      externalReference: (payment['externalReference'] as string | null) ?? null,
      /** True when this response replays an earlier post rather than a new receipt. */
      replayed: meta.replayed,
    };
  }
}
