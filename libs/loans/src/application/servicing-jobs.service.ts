import { hostname } from 'node:os';
import { Injectable, Logger } from '@nestjs/common';
import { Money } from '@los/shared';
// The nightly run writes ledger entries, schedule rows and account state
// together — the same documented debt as the other write-heavy services.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';
import { LedgerEntryType, deriveBalances, prepareEntry, type LedgerLine } from '../domain/ledger';
import { toLedgerLines } from './ledger-lines';
import { accrualsDue, assessDelinquency, type AccrualDue, type OutstandingPeriod } from '../domain/delinquency';

/**
 * How long a run may go without a heartbeat before another worker may take it.
 *
 * Generous on purpose: taking over a run that is merely slow would put two
 * workers on the same loans, which is the exact thing the claim exists to
 * prevent. Waiting too long only delays a repair.
 */
const STALE_RUN_MS = 30 * 60_000;

/** Loans between heartbeats. */
const HEARTBEAT_EVERY = 50;

export interface ServicingRunResult {
  asOf: string;
  loansExamined: number;
  accrualsPosted: number;
  penaltiesCharged: number;
  loansMarkedOverdue: number;
  loansReturnedToCurrent: number;
  errors: { loanNumber: string; message: string }[];
  /** True when another worker already held this date and this call did nothing. */
  skipped: boolean;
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

  /**
   * Claims a run date, or reports that someone else holds it.
   *
   * The unique key on `runDate` is the lock. A second worker's insert loses,
   * which is the whole mechanism — no advisory lock to leak, nothing tied to a
   * connection that a pooled client might not reuse.
   *
   * A run left IN_PROGRESS by a killed worker would otherwise block that date
   * forever, so a stale one is taken over: `heartbeatAt` older than the
   * threshold is evidence the holder is gone, rather than a guess based on when
   * it started. A slow run that is still beating keeps its claim.
   */
  private async claim(
    runDate: Date,
    claimedBy: string,
  ): Promise<{ runId: string } | { heldBy: string | null }> {
    const dateOnly = new Date(runDate.toISOString().slice(0, 10));

    try {
      const run = await this.prisma.servicingRun.create({
        data: { runDate: dateOnly, status: 'IN_PROGRESS', claimedBy },
      });
      return { runId: run.id };
    } catch {
      // Someone already holds this date, or held it and died.
      const existing = await this.prisma.servicingRun.findUnique({
        where: { runDate: dateOnly },
      });

      if (!existing) throw new Error('Could not claim the servicing run.');

      if (existing.status === 'COMPLETED') {
        return { heldBy: 'a completed run' };
      }

      const stale = Date.now() - existing.heartbeatAt.getTime() > STALE_RUN_MS;
      if (existing.status === 'IN_PROGRESS' && !stale) {
        return { heldBy: existing.claimedBy };
      }

      // Failed, or in progress but silent for long enough that the holder is
      // gone. Taken over rather than left blocking the date indefinitely.
      const taken = await this.prisma.servicingRun.update({
        where: { id: existing.id },
        data: {
          status: 'IN_PROGRESS',
          claimedBy,
          startedAt: new Date(),
          heartbeatAt: new Date(),
          finishedAt: null,
          errorMessage: null,
        },
      });

      this.logger.warn(
        `Took over a ${existing.status.toLowerCase()} servicing run for ` +
          `${dateOnly.toISOString().slice(0, 10)} previously held by ${existing.claimedBy ?? 'unknown'}.`,
      );

      return { runId: taken.id };
    }
  }

  async runDailyServicing(
    asOf = new Date(),
    options: { claimedBy?: string; force?: boolean } = {},
  ): Promise<ServicingRunResult> {
    const claimedBy = options.claimedBy ?? `${process.pid}@${hostname()}`;

    // `force` exists for the manual trigger: an operator re-running a completed
    // day on purpose is a different thing from a second replica colliding with
    // the first, and only the second should be refused.
    const claim = options.force
      ? { runId: null as string | null }
      : await this.claim(asOf, claimedBy);

    if ('heldBy' in claim) {
      this.logger.log(
        `Servicing for ${asOf.toISOString().slice(0, 10)} is already held by ${claim.heldBy ?? 'another worker'}; skipping.`,
      );
      return {
        asOf: asOf.toISOString().slice(0, 10),
        loansExamined: 0,
        accrualsPosted: 0,
        penaltiesCharged: 0,
        loansMarkedOverdue: 0,
        loansReturnedToCurrent: 0,
        errors: [],
        skipped: true,
      };
    }

    const runId = claim.runId;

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
      skipped: false,
    };

    let sinceHeartbeat = 0;

    try {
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

        // Beaten periodically rather than per loan: the point is to prove the
        // process is alive, and a write per loan would double the run's writes
        // to say so.
        sinceHeartbeat += 1;
        if (runId && sinceHeartbeat >= HEARTBEAT_EVERY) {
          sinceHeartbeat = 0;
          await this.prisma.servicingRun.update({
            where: { id: runId },
            data: { heartbeatAt: new Date() },
          });
        }
      }
    } catch (error) {
      // Marked FAILED rather than left IN_PROGRESS. The stale-heartbeat rule
      // would eventually free the date anyway, but only after half an hour of
      // the portfolio silently not ageing.
      if (runId) {
        await this.prisma.servicingRun.update({
          where: { id: runId },
          data: {
            status: 'FAILED',
            finishedAt: new Date(),
            errorMessage: error instanceof Error ? error.message : String(error),
          },
        });
      }
      throw error;
    }

    if (runId) {
      await this.prisma.servicingRun.update({
        where: { id: runId },
        data: {
          status: 'COMPLETED',
          finishedAt: new Date(),
          heartbeatAt: new Date(),
          loansExamined: result.loansExamined,
          accrualsPosted: result.accrualsPosted,
          penaltiesCharged: result.penaltiesCharged,
          loansInArrears: result.loansMarkedOverdue,
          failures: result.errors.length > 0 ? (result.errors as never) : undefined,
        },
      });
    }

    this.logger.log(
      `Servicing run as of ${result.asOf}: ${result.loansExamined} loans, ` +
        `${result.accrualsPosted} accruals, ${result.penaltiesCharged} penalties, ` +
        `${result.loansMarkedOverdue} newly in arrears, ${result.errors.length} errors`,
    );

    return result;
  }

  /** Recent runs, newest first — the operator's answer to "did it run?". */
  async recentRuns(limit = 30) {
    const runs = await this.prisma.servicingRun.findMany({
      orderBy: { runDate: 'desc' },
      take: limit,
    });

    return runs.map((run) => ({
      id: run.id,
      runDate: run.runDate.toISOString().slice(0, 10),
      status: run.status,
      claimedBy: run.claimedBy,
      startedAt: run.startedAt.toISOString(),
      finishedAt: run.finishedAt?.toISOString() ?? null,
      loansExamined: run.loansExamined,
      accrualsPosted: run.accrualsPosted,
      penaltiesCharged: run.penaltiesCharged,
      loansInArrears: run.loansInArrears,
      failures: run.failures,
      errorMessage: run.errorMessage,
    }));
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
      toLedgerLines(account.ledgerEntries, currency),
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
          ...toLedgerLines(account.ledgerEntries, currency),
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
