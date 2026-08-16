import { Injectable, NotFoundException } from '@nestjs/common';
import { ApiErrorCode, Money } from '@los/shared';
import { BookingService } from '@los/loans';
// The portal reads across applications, loans, schedules and receipts. Each
// query is scoped by customer id in its `where`, which is the property that
// matters here and is easiest to verify when the queries are visible.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';

/**
 * What a borrower may see, and only that.
 *
 * Every query takes `customerId` as its first argument and puts it in the
 * `where` clause. Not as a check afterwards — as part of the question. A query
 * that fetches by id and then compares owners has already read the row, and one
 * forgotten comparison is a data breach; a query scoped in its predicate cannot
 * return someone else's record to compare in the first place.
 *
 * A record belonging to someone else is reported as **not found**, never as
 * forbidden. "Forbidden" confirms the record exists, which turns a sequential
 * id into a way to count the loan book.
 */
@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly booking: BookingService,
  ) {}

  async applications(customerId: string) {
    const applications = await this.prisma.loanApplication.findMany({
      where: { parties: { some: { customerId, role: 'PRIMARY_BORROWER' } } },
      include: { productVersion: { include: { product: true } }, contract: true },
      orderBy: { createdAt: 'desc' },
    });

    return applications.map((application) => ({
      id: application.id,
      applicationNumber: application.applicationNumber,
      status: application.status,
      productName: application.productVersion.product.name,
      requestedAmount: String(application.requestedAmount),
      requestedTermMonths: application.requestedTermMonths,
      approvedAmount: application.approvedAmount ? String(application.approvedAmount) : null,
      currency: application.currency,
      submittedAt: application.submittedAt?.toISOString() ?? null,
      createdAt: application.createdAt.toISOString(),
      offerExpiresAt: application.offerExpiresAt?.toISOString() ?? null,
      /** Drives the one action the portal offers on an application. */
      canAcceptOffer: application.status === 'APPROVED' && application.contract === null,
    }));
  }

  async application(customerId: string, applicationId: string) {
    const application = await this.prisma.loanApplication.findFirst({
      where: {
        id: applicationId,
        parties: { some: { customerId, role: 'PRIMARY_BORROWER' } },
      },
      include: {
        productVersion: { include: { product: true } },
        contract: { include: { loanAccount: true } },
        statusHistory: { orderBy: { occurredAt: 'asc' } },
        documents: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!application) throw this.notFound();

    return {
      id: application.id,
      applicationNumber: application.applicationNumber,
      status: application.status,
      productName: application.productVersion.product.name,
      requestedAmount: String(application.requestedAmount),
      requestedTermMonths: application.requestedTermMonths,
      approvedAmount: application.approvedAmount ? String(application.approvedAmount) : null,
      approvedTermMonths: application.approvedTermMonths,
      currency: application.currency,
      purpose: application.purpose,
      submittedAt: application.submittedAt?.toISOString() ?? null,
      offerExpiresAt: application.offerExpiresAt?.toISOString() ?? null,
      canAcceptOffer: application.status === 'APPROVED' && application.contract === null,
      contract: application.contract
        ? {
            contractNumber: application.contract.contractNumber,
            status: application.contract.status,
            instalment: String(application.contract.instalment),
            totalRepayable: String(application.contract.totalRepayable),
          }
        : null,
      loanId: application.contract?.loanAccount?.id ?? null,
      documents: application.documents.map((document) => ({
        id: document.id,
        type: document.type,
        fileName: document.fileName,
        status: document.status,
        uploadedAt: document.createdAt.toISOString(),
      })),
      // The borrower's own trail, without internal reasons. "Assessment
      // pipeline" means nothing to them and an internal note could say more
      // than the institution intends to.
      timeline: application.statusHistory.map((entry) => ({
        status: entry.toStatus,
        at: entry.occurredAt.toISOString(),
      })),
    };
  }

  async acceptOffer(customerId: string, applicationId: string) {
    // Ownership proven before anything is booked. `BookingService` is shared
    // with the staff path and takes no customer id, so the scoping has to happen
    // here — and it happens before the call, not after.
    const owned = await this.prisma.loanApplication.findFirst({
      where: { id: applicationId, parties: { some: { customerId, role: 'PRIMARY_BORROWER' } } },
      select: { id: true },
    });

    if (!owned) throw this.notFound();

    return this.booking.acceptOffer(applicationId, { staffId: null, correlationId: null });
  }

  async loans(customerId: string) {
    const loans = await this.prisma.loanAccount.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
    });

    return loans.map((loan) => ({
      id: loan.id,
      loanNumber: loan.loanNumber,
      status: loan.status,
      principal: String(loan.principal),
      instalment: String(loan.instalment),
      currency: loan.currency,
      outstanding: Money.of(String(loan.principalBalance), loan.currency as 'PHP')
        .plus(Money.of(String(loan.interestBalance), loan.currency as 'PHP'))
        .plus(Money.of(String(loan.feeBalance), loan.currency as 'PHP'))
        .plus(Money.of(String(loan.penaltyBalance), loan.currency as 'PHP'))
        .toString(),
      daysPastDue: loan.daysPastDue,
      maturityDate: loan.maturityDate?.toISOString().slice(0, 10) ?? null,
    }));
  }

  async loan(customerId: string, loanId: string) {
    const loan = await this.prisma.loanAccount.findFirst({
      where: { id: loanId, customerId },
      include: {
        schedule: { orderBy: { periodNumber: 'asc' } },
        payments: { where: { status: 'POSTED' }, orderBy: { receivedAt: 'desc' } },
      },
    });

    if (!loan) throw this.notFound();

    const currency = loan.currency as 'PHP';
    const outstanding = Money.of(String(loan.principalBalance), currency)
      .plus(Money.of(String(loan.interestBalance), currency))
      .plus(Money.of(String(loan.feeBalance), currency))
      .plus(Money.of(String(loan.penaltyBalance), currency));

    const nextDue = loan.schedule.find((row) => !row.isSettled) ?? null;

    return {
      id: loan.id,
      loanNumber: loan.loanNumber,
      status: loan.status,
      principal: String(loan.principal),
      instalment: String(loan.instalment),
      currency: loan.currency,
      outstanding: outstanding.toString(),
      totalPaid: String(loan.totalPaid),
      daysPastDue: loan.daysPastDue,
      maturityDate: loan.maturityDate?.toISOString().slice(0, 10) ?? null,
      nextDue: nextDue
        ? {
            periodNumber: nextDue.periodNumber,
            dueDate: nextDue.dueDate.toISOString().slice(0, 10),
            amount: String(nextDue.instalment),
          }
        : null,
      schedule: loan.schedule.map((row) => ({
        periodNumber: row.periodNumber,
        dueDate: row.dueDate.toISOString().slice(0, 10),
        instalment: String(row.instalment),
        principal: String(row.principal),
        interest: String(row.interest),
        isSettled: row.isSettled,
      })),
      // Reversed receipts are filtered out above. A borrower seeing a payment
      // that was struck through would reasonably believe they had paid it.
      payments: loan.payments.map((payment) => ({
        receiptNumber: payment.receiptNumber,
        receivedAt: payment.receivedAt.toISOString().slice(0, 10),
        method: payment.method,
        amount: String(payment.amount),
      })),
    };
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      code: ApiErrorCode.NOT_FOUND,
      message: 'Not found.',
    });
  }
}
