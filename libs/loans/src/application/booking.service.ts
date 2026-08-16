import { createHash } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ApiErrorCode, ApplicationStatus, Money, RoundingMode } from '@los/shared';
import { ProductCatalogueService, buildSchedule } from '@los/loan-products';
import { assertTransition } from '@los/loan-applications';
import { PAYMENT_PROVIDER, PayoutStatus, type PaymentProvider } from '@los/payments';
import { PERMISSIONS, hasPermission, type AuthSubject } from '@los/permissions';
// The booking write spans contract, loan account, schedule, ledger and
// application status in one transaction — the same documented debt as the credit
// services, and for the same reason.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';
import { LedgerEntryType, prepareEntry } from '../domain/ledger';

/**
 * Turning an approved application into a booked, funded loan.
 *
 * Three steps, each its own transaction and each independently idempotent:
 *
 *   acceptOffer   → OFFER_ACCEPTED, contract issued
 *   signContract  → CONTRACT_SIGNED, loan account booked with its schedule
 *   disburse      → funds released, ledger opened, loan ACTIVE
 *
 * They are separate because they happen at different times, by different people,
 * and any of them can fail without undoing the others. Collapsing them into one
 * call would make a failed payout roll back a signature the customer really gave.
 */
@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: ProductCatalogueService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider,
  ) {}

  /**
   * The customer accepts the approved offer, and the contract is issued.
   *
   * The contract snapshots its terms rather than pointing at the application,
   * because the contract is what the borrower signs. A later correction to the
   * application must not silently move the agreed terms.
   */
  async acceptOffer(applicationId: string, actor: { staffId?: string | null; correlationId?: string | null }) {
    const application = await this.prisma.loanApplication.findUnique({
      where: { id: applicationId },
      include: { contract: true },
    });

    if (!application) {
      throw new NotFoundException({
        code: ApiErrorCode.APPLICATION_NOT_FOUND,
        message: 'Application not found.',
      });
    }

    // Idempotent: a repeated acceptance returns the existing contract rather
    // than issuing a second one.
    if (application.contract) {
      return this.presentContract(application.contract);
    }

    if (application.offerExpiresAt && application.offerExpiresAt.getTime() < Date.now()) {
      throw new ConflictException({
        code: ApiErrorCode.OFFER_EXPIRED,
        message: 'This offer has expired. A new assessment is required.',
      });
    }

    assertTransition(application.status as ApplicationStatus, ApplicationStatus.OFFER_ACCEPTED);

    const principal = String(application.approvedAmount ?? application.requestedAmount);
    const termMonths = application.approvedTermMonths ?? application.requestedTermMonths;

    // Re-quoted against the *pinned* version, so the contract's numbers are the
    // ones the decision was made on, not today's product configuration.
    const { version, quote } = await this.catalogue.quoteForVersion({
      versionId: application.productVersionId,
      amount: principal,
      termMonths,
    });

    const now = new Date();

    return this.prisma.transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ nextval: bigint }[]>`
        SELECT nextval('contract_number_seq') AS nextval
      `;
      const sequence = rows[0]?.nextval;
      if (sequence === undefined) {
        throw new Error('Could not obtain a contract number.');
      }

      const contract = await tx.contract.create({
        data: {
          contractNumber: `CON-${now.getUTCFullYear()}-${String(Number(sequence)).padStart(6, '0')}`,
          status: 'PENDING_SIGNATURE',
          applicationId,
          principal,
          annualRate: quote.annualRate,
          termMonths,
          instalment: quote.instalment.toString(),
          totalInterest: quote.totalInterest.toString(),
          totalRepayable: quote.totalRepayable.toString(),
          effectiveAnnualRate: quote.effectiveAnnualRate,
          currency: version.terms.currency,
          issuedAt: now,
          // A contract left unsigned does not stand open forever.
          expiresAt: new Date(now.getTime() + 30 * 86_400_000),
        },
      });

      await tx.loanApplication.update({
        where: { id: applicationId },
        data: { status: 'OFFER_ACCEPTED', acceptedAt: now },
      });

      await tx.applicationStatusHistory.create({
        data: {
          applicationId,
          fromStatus: application.status,
          toStatus: 'OFFER_ACCEPTED',
          actorStaffId: actor.staffId ?? null,
          actorCustomerId: null,
          reason: `Offer accepted; contract ${contract.contractNumber} issued.`,
          correlationId: actor.correlationId ?? null,
        },
      });

      return this.presentContract(contract);
    });
  }

  /**
   * Records a signature and books the loan account with its schedule.
   *
   * The amortisation schedule is written once, here, and never recalculated —
   * it is what the borrower agreed to. Restructuring later supersedes it with a
   * new revision rather than editing these rows.
   */
  async signContract(
    applicationId: string,
    input: {
      signatoryName: string;
      ipAddress?: string | null;
      userAgent?: string | null;
      staffId?: string | null;
      correlationId?: string | null;
    },
  ) {
    const application = await this.prisma.loanApplication.findUnique({
      where: { id: applicationId },
      include: {
        contract: { include: { loanAccount: true } },
        parties: { where: { role: 'PRIMARY_BORROWER' } },
      },
    });

    if (!application?.contract) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'No contract has been issued for this application.',
      });
    }

    const contract = application.contract;

    // Idempotent: signing twice returns the account booked the first time.
    if (contract.loanAccount) {
      return this.presentAccount(contract.loanAccount);
    }

    if (contract.expiresAt && contract.expiresAt.getTime() < Date.now()) {
      throw new ConflictException({
        code: ApiErrorCode.OFFER_EXPIRED,
        message: 'This contract has expired and must be re-issued.',
      });
    }

    const customerId = application.parties[0]?.customerId;
    if (!customerId) {
      throw new ConflictException({
        code: ApiErrorCode.APPLICATION_VALIDATION_ERROR,
        message: 'This application has no primary borrower.',
      });
    }

    assertTransition(application.status as ApplicationStatus, ApplicationStatus.CONTRACT_SIGNED);

    const { version } = await this.catalogue.quoteForVersion({
      versionId: application.productVersionId,
      amount: String(contract.principal),
      termMonths: contract.termMonths,
    });

    const now = new Date();
    const firstDueDate = new Date(now.getTime());
    firstDueDate.setUTCDate(firstDueDate.getUTCDate() + version.terms.firstPaymentOffsetDays);

    const schedule = buildSchedule({
      principal: Money.of(String(contract.principal), version.terms.currency),
      annualRate: String(contract.annualRate),
      periods: contract.termMonths,
      frequency: version.terms.repaymentFrequency,
      method: version.terms.interestMethod,
      firstDueDate,
      rounding: RoundingMode.HALF_UP,
    });

    return this.prisma.transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ nextval: bigint }[]>`
        SELECT nextval('loan_number_seq') AS nextval
      `;
      const sequence = rows[0]?.nextval;
      if (sequence === undefined) {
        throw new Error('Could not obtain a loan number.');
      }

      await tx.contractSignature.create({
        data: {
          contractId: contract.id,
          customerId,
          partyRole: 'PRIMARY_BORROWER',
          method: 'ELECTRONIC_ACCEPTANCE',
          signatoryName: input.signatoryName,
          // Binds the signature to the exact terms presented. Without it, a
          // signature proves only that someone clicked something.
          documentHash: contract.documentHash ?? contractTermsHash(contract),
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        },
      });

      await tx.contract.update({
        where: { id: contract.id },
        data: { status: 'SIGNED', signedAt: now },
      });

      const account = await tx.loanAccount.create({
        data: {
          loanNumber: `LN-${now.getUTCFullYear()}-${String(Number(sequence)).padStart(6, '0')}`,
          status: 'PENDING_DISBURSEMENT',
          contractId: contract.id,
          customerId,
          branchId: application.branchId,
          principal: contract.principal,
          annualRate: contract.annualRate,
          termMonths: contract.termMonths,
          instalment: contract.instalment,
          currency: contract.currency,
          interestMethod: version.terms.interestMethod as never,
          repaymentFrequency: version.terms.repaymentFrequency as never,
          firstDueDate: schedule.entries[0]?.dueDate ?? firstDueDate,
          maturityDate: schedule.entries[schedule.entries.length - 1]?.dueDate ?? null,
        },
      });

      await tx.scheduleEntry.createMany({
        data: schedule.entries.map((entry) => ({
          loanAccountId: account.id,
          periodNumber: entry.periodNumber,
          dueDate: entry.dueDate,
          openingBalance: entry.openingBalance.toString(),
          instalment: entry.instalment.toString(),
          principal: entry.principal.toString(),
          interest: entry.interest.toString(),
          closingBalance: entry.closingBalance.toString(),
        })),
      });

      await tx.loanApplication.update({
        where: { id: applicationId },
        data: { status: 'CONTRACT_SIGNED' },
      });

      await tx.applicationStatusHistory.create({
        data: {
          applicationId,
          fromStatus: application.status,
          toStatus: 'CONTRACT_SIGNED',
          actorStaffId: input.staffId ?? null,
          reason: `Signed by ${input.signatoryName}; loan ${account.loanNumber} booked.`,
          correlationId: input.correlationId ?? null,
        },
      });

      this.logger.log(
        `Booked ${account.loanNumber} with ${schedule.entries.length} schedule periods`,
      );

      return this.presentAccount(account);
    });
  }

  /**
   * Releases the funds.
   *
   * Idempotent on three levels, because paying a borrower twice is the single
   * most expensive defect this system could have:
   *
   *   1. The unique `idempotencyKey` on `disbursement` — a concurrent duplicate
   *      loses the insert rather than paying.
   *   2. An existing settled disbursement short-circuits before any payout.
   *   3. The provider itself is idempotent on the same reference.
   *
   * The ledger entry is written in the same transaction that records
   * settlement, so a funded loan always has an opening balance.
   */
  async disburse(
    loanAccountId: string,
    input: {
      idempotencyKey: string;
      method: string;
      beneficiaryName: string;
      beneficiaryAccountNumber: string;
      beneficiaryBank?: string | null;
      staffId: string;
      correlationId?: string | null;
    },
  ) {
    const account = await this.prisma.loanAccount.findUnique({
      where: { id: loanAccountId },
      include: { contract: { include: { application: true } }, disbursements: true },
    });

    if (!account) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Loan account not found.',
      });
    }

    const existing = account.disbursements.find(
      (disbursement) => disbursement.idempotencyKey === input.idempotencyKey,
    );
    if (existing) {
      // The caller retried. Return what happened the first time; do not pay.
      return this.presentDisbursement(existing, { replayed: true });
    }

    if (account.status !== 'PENDING_DISBURSEMENT') {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: `This loan is ${account.status.toLowerCase().replace(/_/g, ' ')} and cannot be disbursed again.`,
      });
    }

    // Blocking conditions must be satisfied before money moves.
    const openConditions = await this.prisma.approvalCondition.count({
      where: {
        applicationId: account.contract.applicationId,
        status: 'OPEN',
        blocksDisbursement: true,
      },
    });

    if (openConditions > 0) {
      throw new ConflictException({
        code: ApiErrorCode.DISBURSEMENT_BLOCKED_BY_CONDITION,
        message: `${openConditions} approval condition(s) must be satisfied before release.`,
      });
    }

    const { quote } = await this.catalogue.quoteForVersion({
      versionId: account.contract.application.productVersionId,
      amount: String(account.principal),
      termMonths: account.termMonths,
    });

    const gross = Money.of(String(account.principal), account.currency as never);
    const deductions = quote.feeSummary.deductedFromProceeds;
    const net = gross.minus(deductions);

    // Recorded before the payout so a crash mid-payment leaves a PENDING row to
    // reconcile against, rather than money moved with nothing to show for it.
    const disbursement = await this.prisma.disbursement.create({
      data: {
        status: 'PENDING',
        method: input.method as never,
        loanAccountId,
        grossAmount: gross.toString(),
        deductions: deductions.toString(),
        netAmount: net.toString(),
        currency: account.currency,
        beneficiaryName: input.beneficiaryName,
        beneficiaryBank: input.beneficiaryBank ?? null,
        beneficiaryAccountLast4: input.beneficiaryAccountNumber.slice(-4),
        idempotencyKey: input.idempotencyKey,
        preparedByStaffId: input.staffId,
        releasedByStaffId: input.staffId,
        provider: this.payments.name,
      },
    });

    const payout = await this.payments.payout({
      reference: input.idempotencyKey,
      amount: net.toString(),
      currency: account.currency,
      beneficiaryName: input.beneficiaryName,
      beneficiaryAccountNumber: input.beneficiaryAccountNumber,
      beneficiaryBankCode: input.beneficiaryBank ?? null,
      narrative: `Loan ${account.loanNumber}`,
    });

    if (payout.status === PayoutStatus.FAILED) {
      const failed = await this.prisma.disbursement.update({
        where: { id: disbursement.id },
        data: {
          status: 'FAILED',
          providerReference: payout.providerReference,
          providerResponse: payout.providerResponse as never,
          failureReason: payout.failureReason,
        },
      });
      // The loan stays PENDING_DISBURSEMENT and no ledger entry is written: a
      // failed payout must leave no trace of a debt the borrower never received.
      return this.presentDisbursement(failed, { replayed: false });
    }

    const now = new Date();
    const settled = payout.status === PayoutStatus.SETTLED;

    return this.prisma.transaction(async (tx) => {
      const updated = await tx.disbursement.update({
        where: { id: disbursement.id },
        data: {
          status: settled ? 'SETTLED' : 'IN_TRANSIT',
          providerReference: payout.providerReference,
          providerResponse: payout.providerResponse as never,
          releasedAt: now,
          settledAt: settled ? now : null,
        },
      });

      // The opening ledger entry: the debt begins when the money moves.
      const entry = prepareEntry({
        entry: {
          type: LedgerEntryType.DISBURSEMENT,
          amount: gross,
          effectiveDate: now,
          sourceType: 'DISBURSEMENT',
          sourceId: disbursement.id,
          description: `Disbursement of ${account.loanNumber}`,
        },
        previousSequence: 0,
        currentBalance: Money.zero(account.currency as never),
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
          description: entry.description,
          postedByStaffId: input.staffId,
          correlationId: input.correlationId ?? null,
        },
      });

      await tx.loanAccount.update({
        where: { id: loanAccountId },
        data: {
          status: 'ACTIVE',
          disbursedAt: now,
          principalBalance: entry.balanceAfter.toString(),
          // The entry's id, not its sequence number: reconciliation replays the
          // ledger up to this row, and a sequence number is only unique per
          // account.
          balancesAsOfEntryId: posted.id,
        },
      });

      await tx.loanApplication.update({
        where: { id: account.contract.applicationId },
        data: { status: 'DISBURSED', disbursedAt: now, closedAt: now },
      });

      await tx.applicationStatusHistory.create({
        data: {
          applicationId: account.contract.applicationId,
          fromStatus: 'CONTRACT_SIGNED',
          toStatus: 'DISBURSED',
          actorStaffId: input.staffId,
          reason: `Released ${net.toString()} ${account.currency} to ${input.beneficiaryName}.`,
          correlationId: input.correlationId ?? null,
        },
      });

      return this.presentDisbursement(updated, { replayed: payout.wasDuplicate });
    });
  }

  /**
   * The servicing list.
   *
   * Branch-scoped like the application queue, and for the same reason: the
   * filter belongs in the query so the total agrees with the page. A subject
   * with neither the all-branches permission nor a branch sees nothing.
   */
  async listAccounts(
    subject: AuthSubject,
    filter: { status?: string; delinquentOnly?: boolean; q?: string; page: number; pageSize: number },
  ) {
    const seesAllBranches = hasPermission(subject, PERMISSIONS.APPLICATION_READ_ALL_BRANCHES);

    if (!seesAllBranches && subject.branchId == null) {
      return { items: [], page: filter.page, pageSize: filter.pageSize, total: 0, totalPages: 1 };
    }

    const where: Record<string, unknown> = {};
    if (!seesAllBranches) where['branchId'] = subject.branchId;
    if (filter.status) where['status'] = filter.status;
    if (filter.delinquentOnly) where['daysPastDue'] = { gt: 0 };

    if (filter.q) {
      const term = filter.q.trim();
      where['OR'] = [
        { loanNumber: { contains: term, mode: 'insensitive' } },
        {
          customer: {
            OR: [
              { firstName: { contains: term, mode: 'insensitive' } },
              { lastName: { contains: term, mode: 'insensitive' } },
              { customerNumber: { contains: term, mode: 'insensitive' } },
            ],
          },
        },
      ];
    }

    const [total, rows] = await this.prisma.transaction(async (tx) => [
      await tx.loanAccount.count({ where }),
      await tx.loanAccount.findMany({
        where,
        include: { customer: true },
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        loanNumber: row.loanNumber,
        status: row.status,
        borrowerName: `${row.customer.firstName} ${row.customer.lastName}`,
        principal: String(row.principal),
        principalBalance: String(row.principalBalance),
        instalment: String(row.instalment),
        currency: row.currency,
        daysPastDue: row.daysPastDue,
        maturityDate: row.maturityDate?.toISOString().slice(0, 10) ?? null,
      })),
      page: filter.page,
      pageSize: filter.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filter.pageSize)),
    };
  }

  async getAccount(loanAccountId: string) {
    const account = await this.prisma.loanAccount.findUnique({
      where: { id: loanAccountId },
      include: {
        schedule: { orderBy: { periodNumber: 'asc' } },
        ledgerEntries: { orderBy: { sequenceNumber: 'asc' } },
      },
    });

    if (!account) {
      throw new NotFoundException({ code: ApiErrorCode.NOT_FOUND, message: 'Loan account not found.' });
    }

    return {
      ...this.presentAccount(account),
      schedule: account.schedule.map((entry) => ({
        periodNumber: entry.periodNumber,
        dueDate: entry.dueDate.toISOString().slice(0, 10),
        instalment: String(entry.instalment),
        principal: String(entry.principal),
        interest: String(entry.interest),
        closingBalance: String(entry.closingBalance),
        isSettled: entry.isSettled,
      })),
      ledger: account.ledgerEntries.map((entry) => ({
        sequenceNumber: entry.sequenceNumber,
        type: String(entry.type),
        direction: entry.direction,
        amount: String(entry.amount),
        balanceAfter: String(entry.balanceAfter),
        effectiveDate: entry.effectiveDate.toISOString().slice(0, 10),
        description: entry.description,
      })),
    };
  }

  private presentContract(contract: Record<string, unknown>) {
    return {
      id: String(contract['id']),
      contractNumber: String(contract['contractNumber']),
      status: String(contract['status']),
      principal: String(contract['principal']),
      annualRate: String(contract['annualRate']),
      effectiveAnnualRate: String(contract['effectiveAnnualRate']),
      termMonths: Number(contract['termMonths']),
      instalment: String(contract['instalment']),
      totalRepayable: String(contract['totalRepayable']),
      currency: String(contract['currency']),
      expiresAt: (contract['expiresAt'] as Date | null)?.toISOString() ?? null,
    };
  }

  private presentAccount(account: Record<string, unknown>) {
    return {
      id: String(account['id']),
      loanNumber: String(account['loanNumber']),
      status: String(account['status']),
      principal: String(account['principal']),
      instalment: String(account['instalment']),
      termMonths: Number(account['termMonths']),
      currency: String(account['currency']),
      principalBalance: String(account['principalBalance'] ?? '0'),
      firstDueDate: (account['firstDueDate'] as Date | null)?.toISOString().slice(0, 10) ?? null,
      maturityDate: (account['maturityDate'] as Date | null)?.toISOString().slice(0, 10) ?? null,
    };
  }

  private presentDisbursement(disbursement: Record<string, unknown>, meta: { replayed: boolean }) {
    return {
      id: String(disbursement['id']),
      status: String(disbursement['status']),
      grossAmount: String(disbursement['grossAmount']),
      deductions: String(disbursement['deductions']),
      netAmount: String(disbursement['netAmount']),
      currency: String(disbursement['currency']),
      providerReference: (disbursement['providerReference'] as string | null) ?? null,
      failureReason: (disbursement['failureReason'] as string | null) ?? null,
      /** True when this response replays an earlier request rather than a new payment. */
      replayed: meta.replayed,
    };
  }
}

/**
 * A stable hash of the contract's terms.
 *
 * Used as the signed-document hash until rendered PDFs exist. It still binds a
 * signature to specific numbers, which is the property that matters: a
 * signature that proves only "someone clicked" is not evidence of agreement.
 */
function contractTermsHash(contract: Record<string, unknown>): string {
  const canonical = [
    contract['contractNumber'],
    contract['principal'],
    contract['annualRate'],
    contract['termMonths'],
    contract['instalment'],
    contract['totalRepayable'],
    contract['currency'],
  ].join('|');

  return createHash('sha256').update(canonical).digest('hex');
}
