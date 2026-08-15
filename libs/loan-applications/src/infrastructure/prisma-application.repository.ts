import { Injectable } from '@nestjs/common';
import { PrismaService } from '@los/database';
import type { ApplicationStatus } from '@los/shared';
import { formatApplicationNumber } from '../domain/submission';
import type {
  ApplicationRecord,
  ApplicationRepository,
  ApplicationSubmissionSnapshot,
  CreateApplicationInput,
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
