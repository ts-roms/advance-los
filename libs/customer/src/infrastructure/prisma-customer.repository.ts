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
