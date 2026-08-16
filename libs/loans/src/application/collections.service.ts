import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ApiErrorCode, Money } from '@los/shared';
// Collections writes cases, activities and — for a waiver — the ledger, in one
// transaction each. Same documented debt as the other write-heavy services.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';
import { LedgerEntryType, deriveBalances, prepareEntry } from '../domain/ledger';
import { toLedgerLines } from './ledger-lines';

/**
 * Working delinquent accounts.
 *
 * Phase 4 produces the arrears; this is what someone does about them. A case is
 * opened per *episode* of delinquency rather than per loan, because a loan that
 * falls behind, cures, and falls behind again is two pieces of work — and one
 * row per loan would mix the two histories together.
 *
 * Opening is idempotent: the run that ages the book calls it for every
 * delinquent loan every night, and a partial unique index means only the first
 * one wins.
 */
@Injectable()
export class CollectionsService {
  private readonly logger = new Logger(CollectionsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Opens cases for loans in arrears that have none, and closes cases for loans
   * that have cured.
   *
   * Both directions in one pass. A queue that only ever grows is a queue nobody
   * trusts: an officer who keeps finding accounts that are already paid stops
   * reading the list.
   */
  async syncCases(): Promise<{ opened: number; cured: number }> {
    const delinquent = await this.prisma.loanAccount.findMany({
      where: { status: 'ACTIVE', daysPastDue: { gt: 0 } },
      include: { collectionCases: { where: { status: { in: ['OPEN', 'PROMISED'] } } } },
    });

    let opened = 0;
    for (const loan of delinquent) {
      if (loan.collectionCases.length > 0) continue;

      const currency = loan.currency as 'PHP';
      const overdue = Money.of(String(loan.principalBalance), currency)
        .plus(Money.of(String(loan.interestBalance), currency))
        .plus(Money.of(String(loan.penaltyBalance), currency));

      try {
        await this.prisma.transaction(async (tx) => {
          const rows = await tx.$queryRaw<{ nextval: bigint }[]>`
            SELECT nextval('collection_case_number_seq') AS nextval
          `;
          const sequence = rows[0]?.nextval;
          if (sequence === undefined) throw new Error('Could not obtain a case number.');

          await tx.collectionCase.create({
            data: {
              caseNumber: `COL-${new Date().getUTCFullYear()}-${String(Number(sequence)).padStart(6, '0')}`,
              loanAccountId: loan.id,
              status: 'OPEN',
              openedAtDaysPastDue: loan.daysPastDue,
              amountOverdueAtOpen: overdue.toString(),
              currency: loan.currency,
            },
          });
        });
        opened += 1;
      } catch {
        // Lost the race to another worker's pass. The partial unique index did
        // its job; there is nothing to repair.
      }
    }

    // Cured: an open case whose loan is no longer behind.
    const curable = await this.prisma.collectionCase.findMany({
      where: {
        status: { in: ['OPEN', 'PROMISED'] },
        loanAccount: { daysPastDue: 0 },
      },
      select: { id: true },
    });

    if (curable.length > 0) {
      await this.prisma.collectionCase.updateMany({
        where: { id: { in: curable.map((c) => c.id) } },
        data: {
          status: 'CURED',
          closedAt: new Date(),
          closedReason: 'Account brought up to date.',
        },
      });
    }

    if (opened > 0 || curable.length > 0) {
      this.logger.log(`Collections sync: ${opened} case(s) opened, ${curable.length} cured.`);
    }

    return { opened, cured: curable.length };
  }

  /** The queue, worst first. */
  async queue(filter: { assignment?: string; status?: string; branchScope: string | null }) {
    const where: Record<string, unknown> = {
      status: filter.status ? filter.status : { in: ['OPEN', 'PROMISED'] },
    };

    if (filter.assignment === 'UNASSIGNED') where['assignedToStaffId'] = null;
    else if (filter.assignment) where['assignedToStaffId'] = filter.assignment;

    if (filter.branchScope !== null) {
      where['loanAccount'] = { branchId: filter.branchScope };
    }

    const cases = await this.prisma.collectionCase.findMany({
      where,
      include: {
        loanAccount: { include: { customer: true } },
        activities: { orderBy: { occurredAt: 'desc' }, take: 1 },
      },
      // Worst first, then by the oldest promise, so a broken commitment surfaces
      // ahead of an account nobody has spoken to yet.
      orderBy: [{ loanAccount: { daysPastDue: 'desc' } }, { promisedDate: 'asc' }],
      take: 200,
    });

    const today = new Date();

    return cases.map((row) => ({
      id: row.id,
      caseNumber: row.caseNumber,
      status: row.status,
      loanId: row.loanAccountId,
      loanNumber: row.loanAccount.loanNumber,
      borrowerName: `${row.loanAccount.customer.firstName} ${row.loanAccount.customer.lastName}`,
      mobileNumber: row.loanAccount.customer.mobileNumber,
      daysPastDue: row.loanAccount.daysPastDue,
      currency: row.currency,
      amountOverdue: String(row.amountOverdueAtOpen),
      assignedToStaffId: row.assignedToStaffId,
      promisedAmount: row.promisedAmount ? String(row.promisedAmount) : null,
      promisedDate: row.promisedDate?.toISOString().slice(0, 10) ?? null,
      /** A promise whose date has passed and whose case is still in arrears. */
      promiseBroken:
        row.promisedDate !== null && row.promisedDate < today && row.status === 'PROMISED',
      lastActivity: row.activities[0]
        ? {
            type: row.activities[0].type,
            outcome: row.activities[0].outcome,
            at: row.activities[0].occurredAt.toISOString(),
          }
        : null,
      openedAt: row.openedAt.toISOString(),
    }));
  }

  async getCase(caseId: string) {
    const found = await this.prisma.collectionCase.findUnique({
      where: { id: caseId },
      include: {
        loanAccount: { include: { customer: true } },
        activities: { orderBy: { occurredAt: 'desc' } },
      },
    });

    if (!found) throw this.notFound();

    return {
      id: found.id,
      caseNumber: found.caseNumber,
      status: found.status,
      loanId: found.loanAccountId,
      loanNumber: found.loanAccount.loanNumber,
      borrowerName: `${found.loanAccount.customer.firstName} ${found.loanAccount.customer.lastName}`,
      mobileNumber: found.loanAccount.customer.mobileNumber,
      email: found.loanAccount.customer.email,
      daysPastDue: found.loanAccount.daysPastDue,
      currency: found.currency,
      amountOverdueAtOpen: String(found.amountOverdueAtOpen),
      penaltyBalance: String(found.loanAccount.penaltyBalance),
      assignedToStaffId: found.assignedToStaffId,
      promisedAmount: found.promisedAmount ? String(found.promisedAmount) : null,
      promisedDate: found.promisedDate?.toISOString().slice(0, 10) ?? null,
      openedAt: found.openedAt.toISOString(),
      closedAt: found.closedAt?.toISOString() ?? null,
      closedReason: found.closedReason,
      activities: found.activities.map((activity) => ({
        id: activity.id,
        type: activity.type,
        outcome: activity.outcome,
        note: activity.note,
        promisedAmount: activity.promisedAmount ? String(activity.promisedAmount) : null,
        promisedDate: activity.promisedDate?.toISOString().slice(0, 10) ?? null,
        contactedPerson: activity.contactedPerson,
        performedByStaffId: activity.performedByStaffId,
        occurredAt: activity.occurredAt.toISOString(),
      })),
    };
  }

  async assign(caseId: string, staffId: string | null) {
    const found = await this.prisma.collectionCase.findUnique({ where: { id: caseId } });
    if (!found) throw this.notFound();

    if (found.closedAt !== null) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: 'This case is closed and cannot be reassigned.',
      });
    }

    await this.prisma.collectionCase.update({
      where: { id: caseId },
      data: { assignedToStaffId: staffId, assignedAt: staffId ? new Date() : null },
    });

    return this.getCase(caseId);
  }

  /**
   * Records what an officer did.
   *
   * A promise to pay moves the case to PROMISED and copies its terms onto the
   * case, so the queue can sort by them without replaying the log. The log
   * remains the record; the case fields are a projection of its latest promise.
   */
  async logActivity(
    caseId: string,
    input: {
      type: string;
      outcome?: string;
      note?: string | null;
      promisedAmount?: string | null;
      promisedDate?: string | null;
      contactedPerson?: string | null;
      contactedNumber?: string | null;
      staffId: string;
      correlationId?: string | null;
    },
  ) {
    const found = await this.prisma.collectionCase.findUnique({ where: { id: caseId } });
    if (!found) throw this.notFound();

    if (found.closedAt !== null) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: 'This case is closed. Reopen it before recording further activity.',
      });
    }

    if (input.type === 'PROMISE_TO_PAY') {
      if (!input.promisedAmount || !input.promisedDate) {
        throw new ConflictException({
          code: ApiErrorCode.VALIDATION_ERROR,
          message: 'A promise to pay needs both an amount and a date.',
        });
      }

      const promised = new Date(input.promisedDate);
      if (promised < new Date(new Date().toISOString().slice(0, 10))) {
        // A promise in the past is either a typo or a record of something that
        // already happened, and neither should become a live commitment the
        // queue then reports as broken.
        throw new ConflictException({
          code: ApiErrorCode.VALIDATION_ERROR,
          message: 'A promise to pay cannot be dated in the past.',
        });
      }
    }

    await this.prisma.transaction(async (tx) => {
      await tx.collectionActivity.create({
        data: {
          caseId,
          type: input.type as never,
          outcome: (input.outcome ?? 'NOT_APPLICABLE') as never,
          note: input.note ?? null,
          promisedAmount: input.promisedAmount ?? null,
          promisedDate: input.promisedDate ? new Date(input.promisedDate) : null,
          contactedPerson: input.contactedPerson ?? null,
          contactedNumber: input.contactedNumber ?? null,
          performedByStaffId: input.staffId,
          correlationId: input.correlationId ?? null,
        },
      });

      if (input.type === 'PROMISE_TO_PAY') {
        await tx.collectionCase.update({
          where: { id: caseId },
          data: {
            status: 'PROMISED',
            promisedAmount: input.promisedAmount,
            promisedDate: input.promisedDate ? new Date(input.promisedDate) : null,
          },
        });
      }

      if (input.type === 'PROMISE_BROKEN') {
        // Back to OPEN and the promise cleared: leaving a broken promise on the
        // case would keep sorting the queue by a commitment that no longer
        // exists.
        await tx.collectionCase.update({
          where: { id: caseId },
          data: { status: 'OPEN', promisedAmount: null, promisedDate: null },
        });
      }
    });

    return this.getCase(caseId);
  }

  /**
   * Waives a penalty.
   *
   * A concession, not a correction — the charge was correctly raised and is
   * being forgiven. So it posts a PENALTY_WAIVER rather than a REVERSAL: the
   * ledger should show that the institution chose to give something up, which
   * is a different fact from the charge having been a mistake.
   */
  async waivePenalty(
    caseId: string,
    input: { amount: string; reason: string; staffId: string; correlationId?: string | null },
  ) {
    const found = await this.prisma.collectionCase.findUnique({
      where: { id: caseId },
      include: {
        loanAccount: { include: { ledgerEntries: { orderBy: { sequenceNumber: 'asc' } } } },
      },
    });

    if (!found) throw this.notFound();

    const account = found.loanAccount;
    const currency = account.currency as 'PHP';
    const amount = Money.of(input.amount, currency);

    const balances = deriveBalances(toLedgerLines(account.ledgerEntries, currency), currency);

    if (amount.greaterThan(balances.penaltyBalance)) {
      throw new ConflictException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: `Only ${balances.penaltyBalance.toString()} ${account.currency} of penalties is outstanding.`,
      });
    }

    const entry = prepareEntry({
      entry: {
        type: LedgerEntryType.PENALTY_WAIVER,
        amount,
        effectiveDate: new Date(),
        sourceType: 'WAIVER',
        sourceId: caseId,
        description: `Penalty waived: ${input.reason}`,
      },
      previousSequence: account.ledgerEntries.at(-1)?.sequenceNumber ?? 0,
      currentBalance: balances.totalOutstanding,
    });

    await this.prisma.transaction(async (tx) => {
      const posted = await tx.ledgerEntry.create({
        data: {
          loanAccountId: account.id,
          sequenceNumber: entry.sequenceNumber,
          type: entry.type as never,
          direction: entry.direction,
          amount: entry.amount.toString(),
          currency: account.currency,
          balanceAfter: entry.balanceAfter.toString(),
          effectiveDate: entry.effectiveDate,
          sourceType: entry.sourceType,
          sourceId: entry.sourceId,
          description: entry.description,
          postedByStaffId: input.staffId,
          correlationId: input.correlationId ?? null,
        },
      });

      await tx.collectionActivity.create({
        data: {
          caseId,
          type: 'NOTE',
          outcome: 'NOT_APPLICABLE',
          note: `Waived ${amount.toString()} ${account.currency} of penalties: ${input.reason}`,
          performedByStaffId: input.staffId,
          correlationId: input.correlationId ?? null,
        },
      });

      await tx.loanAccount.update({
        where: { id: account.id },
        data: {
          penaltyBalance: balances.penaltyBalance.minus(amount).toString(),
          balancesAsOfEntryId: posted.id,
        },
      });
    });

    this.logger.warn(
      `Penalty waived on ${account.loanNumber}: ${amount.toString()} ${account.currency} — ${input.reason}`,
    );

    return this.getCase(caseId);
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      code: ApiErrorCode.NOT_FOUND,
      message: 'Collection case not found.',
    });
  }
}
