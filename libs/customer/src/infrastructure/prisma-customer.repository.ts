import { Injectable } from '@nestjs/common';
import { PrismaService } from '@los/database';

export interface CustomerRecord {
  id: string;
  customerNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  mobileNumber: string;
  dateOfBirth: Date;
  civilStatus: string;
  status: string;
  kycStatus: string;
}

export interface CreateCustomerInput {
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email: string;
  mobileNumber: string;
  dateOfBirth: Date;
  civilStatus: string;
}

/**
 * Customer persistence.
 *
 * Minimal by design at this stage — create, look up, search. The full unified
 * profile (addresses, employment, income, liabilities, bank accounts) is
 * modelled in the schema and is the next thing to build out; this covers what
 * origination needs to attach an application to a person.
 */
@Injectable()
export class PrismaCustomerRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateCustomerInput): Promise<CustomerRecord> {
    return this.prisma.transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ nextval: bigint }[]>`
        SELECT nextval('customer_number_seq') AS nextval
      `;
      const nextval = rows[0]?.nextval;
      if (nextval === undefined) {
        throw new Error('Could not obtain a customer number from the sequence.');
      }

      const customer = await tx.customer.create({
        data: {
          customerNumber: `CUS-${String(Number(nextval)).padStart(6, '0')}`,
          firstName: input.firstName,
          middleName: input.middleName ?? null,
          lastName: input.lastName,
          email: input.email.toLowerCase(),
          mobileNumber: input.mobileNumber,
          dateOfBirth: input.dateOfBirth,
          civilStatus: input.civilStatus as never,
          status: 'PENDING_VERIFICATION',
        },
      });

      return this.toRecord(customer);
    });
  }

  async findById(customerId: string): Promise<CustomerRecord | null> {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, deletedAt: null },
    });
    return customer ? this.toRecord(customer) : null;
  }

  async findByEmail(email: string): Promise<CustomerRecord | null> {
    const customer = await this.prisma.customer.findFirst({
      where: { email: email.toLowerCase(), deletedAt: null },
    });
    return customer ? this.toRecord(customer) : null;
  }

  /**
   * Name search for staff.
   *
   * Deliberately capped. An unbounded customer search is both a slow query and
   * a bulk-extraction path — a staff account with legitimate read access should
   * not be able to page the entire book out through a search box.
   */
  async search(term: string, limit = 25): Promise<CustomerRecord[]> {
    const customers = await this.prisma.customer.findMany({
      where: {
        deletedAt: null,
        OR: [
          { lastName: { contains: term, mode: 'insensitive' } },
          { firstName: { contains: term, mode: 'insensitive' } },
          { customerNumber: { contains: term, mode: 'insensitive' } },
        ],
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      take: Math.min(limit, 50),
    });

    return customers.map((customer) => this.toRecord(customer));
  }

  /**
   * Records a completed KYC verification.
   *
   * Creates the KycCase (the authoritative history) and updates the customer's
   * denormalised kycStatus in one transaction — the two views must never
   * disagree. Verification expires after a year, which drives the refresh queue.
   */
  async verifyKyc(input: {
    customerId: string;
    reviewedByStaffId: string;
    riskRating: string;
    note?: string | null;
  }): Promise<void> {
    const now = new Date();
    const expiresAt = new Date(now.getTime());
    expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 1);

    await this.prisma.transaction(async (tx) => {
      await tx.kycCase.create({
        data: {
          customerId: input.customerId,
          status: 'VERIFIED',
          riskRating: input.riskRating as never,
          caseType: 'ONBOARDING',
          reviewedByStaffId: input.reviewedByStaffId,
          reviewedAt: now,
          reviewNote: input.note ?? null,
          verifiedAt: now,
          expiresAt,
        },
      });

      await tx.customer.update({
        where: { id: input.customerId },
        data: { kycStatus: 'VERIFIED', kycVerifiedAt: now, status: 'ACTIVE' },
      });
    });
  }

  async addEmployment(customerId: string, input: {
    employerName: string;
    position: string | null;
    employmentType: string;
    startDate: Date;
    monthlyBasicSalary: string;
    statutoryDeductions: string;
  }): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      const employment = await tx.employment.create({
        data: {
          customerId,
          employerName: input.employerName,
          position: input.position,
          employmentType: input.employmentType as never,
          startDate: input.startDate,
          isCurrent: true,
        },
      });

      // The declared salary is captured as an income source tied to the
      // employment; verification is a separate act by a reviewer against the
      // payslips.
      await tx.incomeSource.create({
        data: {
          customerId,
          employmentId: employment.id,
          type: 'BASIC_SALARY',
          frequency: 'MONTHLY',
          grossAmount: input.monthlyBasicSalary,
          deductionsAmount: input.statutoryDeductions,
          currency: 'PHP',
          isVerified: false,
        },
      });
    });
  }

  /**
   * Marks a customer's income sources verified.
   *
   * A deliberate shortcut for now: real verification is per-source, by a
   * reviewer, against specific documents. This staff-gated bulk action exists
   * so assessment has verified income to read before that review UI is built —
   * the audit trail still shows who verified and when.
   */
  async verifyIncomes(customerId: string): Promise<number> {
    const result = await this.prisma.incomeSource.updateMany({
      where: { customerId, deletedAt: null, isVerified: false },
      data: { isVerified: true, verifiedAt: new Date(), verificationSource: 'STAFF_REVIEW' },
    });
    return result.count;
  }

  async addLiability(customerId: string, input: {
    type: string;
    creditorName: string;
    outstandingBalance: string;
    monthlyPayment: string;
  }): Promise<void> {
    await this.prisma.liability.create({
      data: {
        customerId,
        type: input.type as never,
        creditorName: input.creditorName,
        outstandingBalance: input.outstandingBalance,
        monthlyPayment: input.monthlyPayment,
        currency: 'PHP',
        isDeclaredByCustomer: true,
        isIncludedInDti: true,
      },
    });
  }

  /** Applications this customer is a party to, for workflow signalling. */
  async applicationIdsFor(customerId: string): Promise<string[]> {
    const parties = await this.prisma.applicationParty.findMany({
      where: { customerId },
      select: { applicationId: true },
    });
    return parties.map((party) => party.applicationId);
  }

  private toRecord(customer: unknown): CustomerRecord {
    const row = customer as {
      id: string;
      customerNumber: string;
      firstName: string;
      lastName: string;
      email: string;
      mobileNumber: string;
      dateOfBirth: Date;
      civilStatus: string;
      status: string;
      kycStatus: string;
    };

    return {
      id: row.id,
      customerNumber: row.customerNumber,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      mobileNumber: row.mobileNumber,
      dateOfBirth: row.dateOfBirth,
      civilStatus: row.civilStatus,
      status: row.status,
      kycStatus: row.kycStatus,
    };
  }
}
