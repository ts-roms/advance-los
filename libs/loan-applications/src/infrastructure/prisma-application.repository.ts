import { Injectable } from '@nestjs/common';
import { PrismaService } from '@los/database';
import type { ApplicationStatus } from '@los/shared';
import { formatApplicationNumber } from '../domain/submission';
import type {
  ApplicationQueueFilter,
  ApplicationQueueRow,
  ApplicationRecord,
  ApplicationRepository,
  ApplicationStaffDetail,
  ApplicationSubmissionSnapshot,
  CreateApplicationInput,
  Paginated,
} from '../domain/ports';

@Injectable()
export class PrismaApplicationRepository implements ApplicationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates a draft application.
   *
   * One transaction covers the reference number, the application row, the
   * primary-borrower party link and the opening history entry. A partial version
   * of any of those is worse than none: an application with no party is
   * unattributable, and one with no opening history entry has a trail that does
   * not start at the beginning.
   */
  async create(input: CreateApplicationInput): Promise<ApplicationRecord> {
    return this.prisma.transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ nextval: bigint }[]>`
        SELECT nextval('application_number_seq') AS nextval
      `;
      const nextval = rows[0]?.nextval;
      if (nextval === undefined) {
        throw new Error('Could not obtain an application number from the sequence.');
      }

      const applicationNumber = formatApplicationNumber(
        new Date().getUTCFullYear(),
        Number(nextval),
      );

      const application = await tx.loanApplication.create({
        data: {
          applicationNumber,
          status: 'DRAFT',
          productVersionId: input.productVersionId,
          branchId: input.branchId,
          requestedAmount: input.requestedAmount,
          requestedTermMonths: input.requestedTermMonths,
          currency: input.currency,
          purpose: input.purpose,
          channel: input.channel,
          completedSteps: [],
          parties: {
            create: {
              customerId: input.customerId,
              role: 'PRIMARY_BORROWER',
              includeIncomeInAffordability: true,
            },
          },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: 'DRAFT',
              actorStaffId: input.createdByStaffId,
              actorSystem: input.createdByStaffId ? null : 'CUSTOMER_PORTAL',
              reason: 'Application started.',
            },
          },
        },
        include: { parties: true },
      });

      return this.toRecord(application);
    });
  }

  async findById(applicationId: string): Promise<ApplicationRecord | null> {
    const application = await this.prisma.loanApplication.findUnique({
      where: { id: applicationId },
      include: { parties: true },
    });
    return application ? this.toRecord(application) : null;
  }

  async findByNumber(applicationNumber: string): Promise<ApplicationRecord | null> {
    const application = await this.prisma.loanApplication.findUnique({
      where: { applicationNumber },
      include: { parties: true },
    });
    return application ? this.toRecord(application) : null;
  }

  /**
   * The staff work queue.
   *
   * Branch scope is part of the `where`, so the count and the page agree. The
   * count is issued in the same transaction as the page for the same reason:
   * counting separately can report a total that no page will ever contain.
   */
  async queue(filter: ApplicationQueueFilter): Promise<Paginated<ApplicationQueueRow>> {
    const where: Record<string, unknown> = {};

    if (filter.statuses?.length) {
      where['status'] = { in: filter.statuses };
    }

    if (filter.branchScope !== null) {
      where['branchId'] = filter.branchScope;
    }

    if (filter.productCode) {
      where['productVersion'] = { product: { code: filter.productCode } };
    }

    if (filter.assignment === 'UNASSIGNED') {
      where['assignedToStaffId'] = null;
    } else if (filter.assignment) {
      where['assignedToStaffId'] = filter.assignment;
    }

    if (filter.search) {
      const term = filter.search.trim();
      where['OR'] = [
        { applicationNumber: { contains: term, mode: 'insensitive' } },
        {
          parties: {
            some: {
              role: 'PRIMARY_BORROWER',
              customer: {
                OR: [
                  { firstName: { contains: term, mode: 'insensitive' } },
                  { lastName: { contains: term, mode: 'insensitive' } },
                  { customerNumber: { contains: term, mode: 'insensitive' } },
                ],
              },
            },
          },
        },
      ];
    }

    // Ordered by when it entered the queue, not by when it was created: an
    // application submitted today should be worked before a draft that has sat
    // untouched for a month. Nulls (drafts) fall back to creation order.
    const direction = filter.sort === 'OLDEST' ? 'asc' : 'desc';

    const [total, rows] = await this.prisma.transaction(async (tx) => [
      await tx.loanApplication.count({ where }),
      await tx.loanApplication.findMany({
        where,
        include: {
          productVersion: { include: { product: true } },
          assignedToStaff: true,
          parties: {
            where: { role: 'PRIMARY_BORROWER' },
            include: { customer: true },
            take: 1,
          },
        },
        orderBy: [{ submittedAt: { sort: direction, nulls: 'last' } }, { createdAt: direction }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
    ]);

    return {
      items: rows.map((row) => {
        const customer = row.parties[0]?.customer;
        return {
          id: row.id,
          applicationNumber: row.applicationNumber,
          status: row.status as ApplicationStatus,
          productCode: row.productVersion.product.code,
          productName: row.productVersion.product.name,
          applicantName: customer ? `${customer.firstName} ${customer.lastName}` : null,
          requestedAmount: String(row.requestedAmount),
          requestedTermMonths: row.requestedTermMonths,
          currency: row.currency,
          branchId: row.branchId,
          assignedToStaffId: row.assignedToStaffId,
          assignedToName: row.assignedToStaff
            ? `${row.assignedToStaff.firstName} ${row.assignedToStaff.lastName}`
            : null,
          createdAt: row.createdAt,
          submittedAt: row.submittedAt,
        };
      }),
      page: filter.page,
      pageSize: filter.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filter.pageSize)),
    };
  }

  async staffDetail(applicationId: string): Promise<ApplicationStaffDetail | null> {
    const application = await this.prisma.loanApplication.findUnique({
      where: { id: applicationId },
      include: {
        assignedToStaff: true,
        parties: { where: { role: 'PRIMARY_BORROWER' }, include: { customer: true }, take: 1 },
        contract: { include: { loanAccount: true } },
        statusHistory: { orderBy: { occurredAt: 'asc' } },
      },
    });

    if (!application) return null;

    // `actorStaffId` is a plain column, not a relation — history is append-only
    // and must survive a staff record being removed, so it does not point at
    // one. Names are resolved separately, in a single batched query rather than
    // one per row.
    const actorIds = [
      ...new Set(
        application.statusHistory
          .map((entry) => entry.actorStaffId)
          .filter((id): id is string => id !== null),
      ),
    ];

    const actors = actorIds.length
      ? await this.prisma.staffUser.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, firstName: true, lastName: true },
        })
      : [];

    const actorNames = new Map(
      actors.map((actor) => [actor.id, `${actor.firstName} ${actor.lastName}`]),
    );

    const customer = application.parties[0]?.customer ?? null;

    return {
      applicant: customer
        ? {
            id: customer.id,
            customerNumber: customer.customerNumber,
            fullName: `${customer.firstName} ${customer.lastName}`,
            email: customer.email,
            mobileNumber: customer.mobileNumber,
            kycStatus: customer.kycStatus,
          }
        : null,
      approvedAmount: application.approvedAmount ? String(application.approvedAmount) : null,
      approvedTermMonths: application.approvedTermMonths,
      offerExpiresAt: application.offerExpiresAt,
      assignedToName: application.assignedToStaff
        ? `${application.assignedToStaff.firstName} ${application.assignedToStaff.lastName}`
        : null,
      contract: application.contract
        ? {
            id: application.contract.id,
            contractNumber: application.contract.contractNumber,
            status: application.contract.status,
          }
        : null,
      loanAccount: application.contract?.loanAccount
        ? {
            id: application.contract.loanAccount.id,
            loanNumber: application.contract.loanAccount.loanNumber,
            status: application.contract.loanAccount.status,
          }
        : null,
      history: application.statusHistory.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        reason: entry.reason,
        // Falls back to the system that acted. Null for neither is meaningful
        // rather than missing: it distinguishes an act by a person from one by
        // the engine, which is the first thing anyone reading a trail asks.
        actorName: (entry.actorStaffId ? actorNames.get(entry.actorStaffId) : null) ??
          entry.actorSystem ??
          null,
        at: entry.occurredAt,
      })),
    };
  }

  async listForCustomer(customerId: string): Promise<ApplicationRecord[]> {
    const applications = await this.prisma.loanApplication.findMany({
      where: { parties: { some: { customerId } } },
      include: { parties: true },
      orderBy: { createdAt: 'desc' },
    });
    return applications.map((application) => this.toRecord(application));
  }

  async saveDraft(
    applicationId: string,
    input: {
      requestedAmount?: string;
      requestedTermMonths?: number;
      purpose?: string | null;
      completedSteps?: string[];
      currentStep?: string | null;
      draftData?: unknown;
    },
  ): Promise<ApplicationRecord> {
    const application = await this.prisma.loanApplication.update({
      where: { id: applicationId },
      data: {
        ...(input.requestedAmount !== undefined && { requestedAmount: input.requestedAmount }),
        ...(input.requestedTermMonths !== undefined && {
          requestedTermMonths: input.requestedTermMonths,
        }),
        ...(input.purpose !== undefined && { purpose: input.purpose }),
        ...(input.completedSteps !== undefined && { completedSteps: input.completedSteps }),
        ...(input.currentStep !== undefined && { currentStep: input.currentStep }),
        ...(input.draftData !== undefined && { draftData: input.draftData as never }),
      },
      include: { parties: true },
    });

    return this.toRecord(application);
  }

  async transitionStatus(input: {
    applicationId: string;
    from: ApplicationStatus;
    to: ApplicationStatus;
    actorStaffId?: string | null;
    actorCustomerId?: string | null;
    actorSystem?: string | null;
    reason?: string | null;
    correlationId?: string | null;
  }): Promise<ApplicationRecord> {
    return this.prisma.transaction(async (tx) => {
      // The `status` in the where clause is an optimistic concurrency check:
      // two officers acting on the same file at once means the second update
      // matches no row and fails, rather than silently overwriting the first
      // decision.
      const updated = await tx.loanApplication.updateMany({
        where: { id: input.applicationId, status: input.from },
        data: {
          status: input.to,
          ...(input.to === 'SUBMITTED' && { submittedAt: new Date() }),
        },
      });

      if (updated.count === 0) {
        throw new Error(
          `Application ${input.applicationId} was no longer in ${input.from}; it was changed concurrently.`,
        );
      }

      await tx.applicationStatusHistory.create({
        data: {
          applicationId: input.applicationId,
          fromStatus: input.from,
          toStatus: input.to,
          actorStaffId: input.actorStaffId ?? null,
          actorCustomerId: input.actorCustomerId ?? null,
          actorSystem: input.actorSystem ?? null,
          reason: input.reason ?? null,
          correlationId: input.correlationId ?? null,
        },
      });

      const application = await tx.loanApplication.findUniqueOrThrow({
        where: { id: input.applicationId },
        include: { parties: true },
      });

      return this.toRecord(application);
    });
  }

  async loadSubmissionSnapshot(applicationId: string): Promise<ApplicationSubmissionSnapshot | null> {
    const application = await this.prisma.loanApplication.findUnique({
      where: { id: applicationId },
      include: {
        parties: { include: { customer: { include: { employments: true } } } },
        documents: true,
        collateral: true,
        consents: true,
        productVersion: { include: { documentRequirements: true } },
      },
    });

    if (!application) return null;

    const row = application as unknown as {
      parties: {
        role: string;
        customer: {
          civilStatus: string;
          dateOfBirth: Date;
          employments: { employmentType: string; isCurrent: boolean }[];
        };
      }[];
      // The Prisma field is `type`; `documentType` exists only on the *requirement*.
      documents: { type: string; status: string; documentDate: Date | null }[];
      collateral: unknown[];
      consents: { type: string; isGranted: boolean; grantedAt: Date }[];
      productVersion: { documentRequirements: Record<string, unknown>[] };
    };

    const primary = row.parties.find((party) => party.role === 'PRIMARY_BORROWER');
    const currentEmployment = primary?.customer.employments.find((e) => e.isCurrent);

    // Consent is append-only, so "currently granted" is the most recent row per
    // type — not merely the existence of a granting row.
    const latestConsent = new Map<string, { isGranted: boolean; grantedAt: Date }>();
    for (const consent of row.consents) {
      const existing = latestConsent.get(consent.type);
      if (!existing || consent.grantedAt > existing.grantedAt) {
        latestConsent.set(consent.type, {
          isGranted: consent.isGranted,
          grantedAt: consent.grantedAt,
        });
      }
    }

    return {
      application: this.toRecord(application),
      documentRequirements: row.productVersion.documentRequirements.map((requirement) => ({
        id: String(requirement['id']),
        documentType: String(requirement['documentType']),
        name: String(requirement['name']),
        isMandatory: Boolean(requirement['isMandatory']),
        appliesToPartyRole: (requirement['appliesToPartyRole'] as string | null) ?? null,
        conditionExpression: requirement['conditionExpression'] ?? null,
        maxAgeDays: (requirement['maxAgeDays'] as number | null) ?? null,
        minCount: Number(requirement['minCount'] ?? 1),
      })),
      uploadedDocuments: row.documents.map((document) => ({
        documentType: document.type,
        status: document.status,
        documentDate: document.documentDate,
      })),
      grantedConsentTypes: [...latestConsent.entries()]
        .filter(([, value]) => value.isGranted)
        .map(([type]) => type),
      collateralCount: row.collateral.length,
      guarantorCount: row.parties.filter((party) => party.role === 'GUARANTOR').length,
      facts: {
        civilStatus: primary?.customer.civilStatus ?? null,
        employmentType: currentEmployment?.employmentType ?? null,
        applicantAge: primary ? yearsBetween(primary.customer.dateOfBirth, new Date()) : null,
      },
    };
  }

  async recordConsents(input: {
    applicationId: string;
    customerId: string;
    entries: {
      type: string;
      documentVersion: string;
      documentHash: string;
      isGranted: boolean;
      ipAddress: string | null;
      userAgent: string | null;
      channel: string;
    }[];
  }): Promise<void> {
    await this.prisma.consent.createMany({
      data: input.entries.map((entry) => ({
        customerId: input.customerId,
        loanApplicationId: input.applicationId,
        type: entry.type as never,
        documentVersion: entry.documentVersion,
        documentHash: entry.documentHash,
        isGranted: entry.isGranted,
        ipAddress: entry.ipAddress,
        userAgent: entry.userAgent,
        channel: entry.channel,
      })),
    });
  }

  private toRecord(application: unknown): ApplicationRecord {
    const row = application as {
      id: string;
      applicationNumber: string;
      status: string;
      productVersionId: string;
      branchId: string | null;
      requestedAmount: unknown;
      requestedTermMonths: number;
      currency: string;
      purpose: string | null;
      completedSteps: string[];
      currentStep: string | null;
      draftData: unknown;
      channel: string;
      createdAt: Date;
      submittedAt: Date | null;
      parties?: { customerId: string; role: string }[];
    };

    return {
      id: row.id,
      applicationNumber: row.applicationNumber,
      status: row.status as ApplicationStatus,
      productVersionId: row.productVersionId,
      branchId: row.branchId,
      requestedAmount: String(row.requestedAmount),
      requestedTermMonths: row.requestedTermMonths,
      currency: row.currency,
      purpose: row.purpose,
      completedSteps: row.completedSteps,
      currentStep: row.currentStep,
      draftData: row.draftData,
      channel: row.channel,
      createdAt: row.createdAt,
      submittedAt: row.submittedAt,
      primaryCustomerId:
        row.parties?.find((party) => party.role === 'PRIMARY_BORROWER')?.customerId ?? null,
    };
  }
}

/** Whole years between two dates, clamped at zero. */
function yearsBetween(from: Date, to: Date): number {
  let years = to.getUTCFullYear() - from.getUTCFullYear();
  const monthDelta = to.getUTCMonth() - from.getUTCMonth();
  if (monthDelta < 0 || (monthDelta === 0 && to.getUTCDate() < from.getUTCDate())) {
    years -= 1;
  }
  return Math.max(0, years);
}
