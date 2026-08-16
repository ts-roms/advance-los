import { Injectable, Logger } from '@nestjs/common';
import { Money } from '@los/shared';
// The nightly run writes ledger entries, schedule rows and account state
// together — the same documented debt as the other write-heavy services.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';
import { LedgerEntryType, deriveBalances, prepareEntry, type LedgerLine } from '../domain/ledger';
import { accrualsDue, assessDelinquency, type AccrualDue, type OutstandingPeriod } from '../domain/delinquency';

export interface ServicingRunResult {
  asOf: string;
  loansExamined: number;
  accrualsPosted: number;
  penaltiesCharged: number;
  loansMarkedOverdue: number;
  loansReturnedToCurrent: number;
  errors: { loanNumber: string; message: string }[];
}

/**
 * The nightly servicing run.
 *
 * Two things happen per loan, in this order and for a reason: interest is
 * accrued first, then arrears are assessed. Assessing before accruing would
 * measure a balance that does not yet include the interest the borrower owes,
 * so a loan could look current on the night its instalment fell due.
 *
 * The whole run is idempotent. It is a scheduled job, which means it will be
 * re-run — after a crash, after a deploy, by an operator who is not sure the
 * first run finished. Every write here is guarded by what the ledger already
 * carries, so running it five times has the same effect as running it once.
 *
 * Each loan is its own transaction. One loan with bad data must not stop the
 * other ten thousand from being aged, and a single transaction over the whole
 * book would hold locks for the length of the run.
 */
@Injectable()
export class ServicingJobsService {
  private readonly logger = new Logger(ServicingJobsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async runDailyServicing(asOf = new Date()): Promise<ServicingRunResult> {
    const loans = await this.prisma.loanAccount.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, loanNumber: true },
    });

    const result: ServicingRunResult = {
      asOf: asOf.toISOString().slice(0, 10),
      loansExamined: loans.length,
      accrualsPosted: 0,
      penaltiesCharged: 0,
      loansMarkedOverdue: 0,
      loansReturnedToCurrent: 0,
      errors: [],
    };

    for (const loan of loans) {
      try {
        const outcome = await this.serviceOne(loan.id, asOf);
        result.accrualsPosted += outcome.accruals;
        result.penaltiesCharged += outcome.penalties;
        if (outcome.becameOverdue) result.loansMarkedOverdue += 1;
        if (outcome.becameCurrent) result.loansReturnedToCurrent += 1;
      } catch (error) {
        // Recorded and carried past, not swallowed. A run that reports which
        // loans it could not age is useful; one that dies on the first bad row
        // leaves the rest of the book un-aged with nothing to show for it.
        result.errors.push({
          loanNumber: loan.loanNumber,
          message: error instanceof Error ? error.message : String(error),
        });
        this.logger.error(`Servicing ${loan.loanNumber} failed: ${String(error)}`);
      }
    }

    this.logger.log(
      `Servicing run as of ${result.asOf}: ${result.loansExamined} loans, ` +
        `${result.accrualsPosted} accruals, ${result.penaltiesCharged} penalties, ` +
        `${result.loansMarkedOverdue} newly overdue, ${result.errors.length} errors`,
    );

    return result;
  }

  private async serviceOne(loanAccountId: string, asOf: Date) {
    const account = await this.prisma.loanAccount.findUniqueOrThrow({
      where: { id: loanAccountId },
      include: {
        schedule: { orderBy: { periodNumber: 'asc' } },
        ledgerEntries: { orderBy: { sequenceNumber: 'asc' } },
        contract: { include: { application: true } },
      },
    });

    const currency = account.currency as 'PHP';

    // The *pinned* version's policy, not today's. A product repriced last week
    // must not retroactively change the penalty rate on a loan written under
    // the old terms — that is the whole point of pinning (ADR-0004).
    const version = await this.prisma.loanProductVersion.findUniqueOrThrow({
      where: { id: account.contract.application.productVersionId },
      select: { gracePeriodDays: true, latePenaltyGraceDays: true, latePenaltyRate: true },
    });

    const raised = { interest: new Map<string, Money>(), penalty: new Map<string, Money>() };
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

    const accruals = accrualsDue(
      account.schedule
        .filter((row) => !row.isSettled)
        .map(
          (row): AccrualDue => ({
            scheduleEntryId: row.id,
            periodNumber: row.periodNumber,
            dueDate: row.dueDate,
            scheduled: Money.of(String(row.interest), currency),
            accrued: raised.interest.get(row.id) ?? Money.zero(currency),
          }),
        ),
      asOf,
    );

    const outstanding: OutstandingPeriod[] = account.schedule
      .filter((row) => !row.isSettled)
      .map((row) => {
        const instalment = Money.of(String(row.instalment), currency);
        const paid = Money.of(String(row.principalPaid), currency).plus(
          Money.of(String(row.interestPaid), currency),
        );
        return {
          scheduleEntryId: row.id,
          periodNumber: row.periodNumber,
          dueDate: row.dueDate,
          instalment,
          outstanding: instalment.minus(paid),
          // From the ledger, not the schedule column, so a charge that failed
          // to write to the column cannot cause a second one to be raised.
          penaltyCharged: raised.penalty.get(row.id) ?? Money.zero(currency),
        };
      });

    const delinquency = assessDelinquency(
      outstanding,
      {
        gracePeriodDays: version.gracePeriodDays,
        penaltyGraceDays: version.latePenaltyGraceDays,
        latePenaltyRate: version.latePenaltyRate ? String(version.latePenaltyRate) : null,
      },
      asOf,
      currency,
    );

    // Delinquency is a *measurement*, not a lifecycle state. There is no
    // OVERDUE status and there should not be: `daysPastDue` already says how
    // late the loan is, and a status derived from it would be a second source
    // of truth that can disagree with the first — the same reason balances are
    // derived from the ledger rather than stored (ADR-0008).
    const wasOverdue = account.daysPastDue > 0;
    const isOverdue = delinquency.daysPastDue > 0;

    if (accruals.length === 0 && delinquency.penalties.length === 0 && wasOverdue === isOverdue && account.daysPastDue === delinquency.daysPastDue) {
      // Nothing to do. Skipping the transaction entirely keeps a nightly run
      // over a mostly-current book cheap.
      return { accruals: 0, penalties: 0, becameOverdue: false, becameCurrent: false };
    }

    let sequence = account.ledgerEntries.at(-1)?.sequenceNumber ?? 0;
    let balance = deriveBalances(
      account.ledgerEntries.map(
        (entry): LedgerLine => ({
          type: entry.type as LedgerEntryType,
          direction: entry.direction as 'DEBIT' | 'CREDIT',
          amount: Money.of(String(entry.amount), currency),
        }),
      ),
      currency,
    ).totalOutstanding;

    await this.prisma.transaction(async (tx) => {
      let lastEntryId: string | null = account.balancesAsOfEntryId;

      const post = async (
        type: LedgerEntryType,
        amount: Money,
        scheduleEntryId: string,
        sourceType: string,
        description: string,
      ) => {
        const entry = prepareEntry({
          entry: { type, amount, effectiveDate: asOf, sourceType, scheduleEntryId, description },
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
            scheduleEntryId: entry.scheduleEntryId,
            description: entry.description,
            postedBySystem: 'servicing-run',
          },
        });

        sequence = entry.sequenceNumber;
        balance = entry.balanceAfter;
        lastEntryId = posted.id;
      };

      for (const accrual of accruals) {
        await post(
          LedgerEntryType.INTEREST_ACCRUAL,
          accrual.amount,
          accrual.scheduleEntryId,
          'ACCRUAL',
          `Interest accrued for period ${accrual.periodNumber}`,
        );
      }

      for (const penalty of delinquency.penalties) {
        await post(
          LedgerEntryType.PENALTY_CHARGE,
          penalty.amount,
          penalty.scheduleEntryId,
          'PENALTY',
          `Late payment charge for period ${penalty.periodNumber}`,
        );

        await tx.scheduleEntry.update({
          where: { id: penalty.scheduleEntryId },
          data: { penaltyCharged: { increment: penalty.amount.toString() } },
        });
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
          ...accruals.map(
            (accrual): LedgerLine => ({
              type: LedgerEntryType.INTEREST_ACCRUAL,
              direction: 'DEBIT',
              amount: accrual.amount,
            }),
          ),
          ...delinquency.penalties.map(
            (penalty): LedgerLine => ({
              type: LedgerEntryType.PENALTY_CHARGE,
              direction: 'DEBIT',
              amount: penalty.amount,
            }),
          ),
        ],
        currency,
      );

      await tx.loanAccount.update({
        where: { id: loanAccountId },
        data: {
          // Status is left alone. Ageing a loan is not a lifecycle decision —
          // closing, writing off and restructuring are, and none of them are
          // this job's to make.
          daysPastDue: delinquency.daysPastDue,
          principalBalance: after.principalBalance.toString(),
          interestBalance: after.interestBalance.toString(),
          feeBalance: after.feeBalance.toString(),
          penaltyBalance: after.penaltyBalance.toString(),
          totalPaid: after.totalPaid.toString(),
          balancesAsOfEntryId: lastEntryId,
        },
      });
    });

    return {
      accruals: accruals.length,
      penalties: delinquency.penalties.length,
      becameOverdue: isOverdue && !wasOverdue,
      becameCurrent: !isOverdue && wasOverdue,
    };
  }

  /** The collections view: delinquent accounts, worst first. */
  async delinquentAccounts(limit = 100) {
    const loans = await this.prisma.loanAccount.findMany({
      // Driven by the measurement, not by a status flag, so the queue cannot
      // disagree with the number shown beside each loan.
      where: { status: 'ACTIVE', daysPastDue: { gt: 0 } },
      orderBy: [{ daysPastDue: 'desc' }, { principalBalance: 'desc' }],
      take: limit,
      include: { customer: true },
    });

    return loans.map((loan) => ({
      id: loan.id,
      loanNumber: loan.loanNumber,
      borrowerName: `${loan.customer.firstName} ${loan.customer.lastName}`,
      daysPastDue: loan.daysPastDue,
      principalBalance: String(loan.principalBalance),
      penaltyBalance: String(loan.penaltyBalance),
      currency: loan.currency,
      branchId: loan.branchId,
    }));
  }
}
