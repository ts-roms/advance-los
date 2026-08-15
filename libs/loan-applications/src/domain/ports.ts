import type { ApplicationStatus } from '@los/shared';
import type { DocumentRequirement, UploadedDocument } from './submission';

/**
 * Ports for the origination context.
 *
 * As elsewhere, the application layer talks to these interfaces and the Prisma
 * implementations live in `../infrastructure/`.
 */

export interface ApplicationRecord {
  id: string;
  applicationNumber: string;
  status: ApplicationStatus;
  productVersionId: string;
  branchId: string | null;
  requestedAmount: string;
  requestedTermMonths: number;
  currency: string;
  purpose: string | null;
  completedSteps: string[];
  currentStep: string | null;
  draftData: unknown;
  channel: string;
  createdAt: Date;
  submittedAt: Date | null;
  primaryCustomerId: string | null;
}

/** Everything needed to decide whether an application may be submitted. */
export interface ApplicationSubmissionSnapshot {
  application: ApplicationRecord;
  documentRequirements: DocumentRequirement[];
  uploadedDocuments: UploadedDocument[];
  grantedConsentTypes: string[];
  collateralCount: number;
  guarantorCount: number;
  /** Applicant facts for evaluating conditional document requirements. */
  facts: Record<string, string | number | boolean | null>;
}

export interface CreateApplicationInput {
  productVersionId: string;
  customerId: string;
  branchId: string | null;
  requestedAmount: string;
  requestedTermMonths: number;
  currency: string;
  purpose: string | null;
  channel: string;
  createdByStaffId: string | null;
}

export interface ApplicationRepository {
  create(input: CreateApplicationInput): Promise<ApplicationRecord>;
  findById(applicationId: string): Promise<ApplicationRecord | null>;
  findByNumber(applicationNumber: string): Promise<ApplicationRecord | null>;

  /** Applications a customer holds, newest first. */
  listForCustomer(customerId: string): Promise<ApplicationRecord[]>;

  /**
   * Saves wizard progress. Only ever called on a DRAFT — the service enforces
   * that, and the repository does not second-guess it.
   */
  saveDraft(
    applicationId: string,
    input: {
      requestedAmount?: string;
      requestedTermMonths?: number;
      purpose?: string | null;
      completedSteps?: string[];
      currentStep?: string | null;
      draftData?: unknown;
    },
  ): Promise<ApplicationRecord>;

  /**
   * Moves an application to a new status and appends to its history, in one
   * transaction.
   *
   * Both halves or neither: a status change with no history row is an
   * application whose trail has a hole in it, and the trail is what an auditor
   * reads.
   */
  transitionStatus(input: {
    applicationId: string;
    from: ApplicationStatus;
    to: ApplicationStatus;
    actorStaffId?: string | null;
    actorCustomerId?: string | null;
    actorSystem?: string | null;
    reason?: string | null;
    correlationId?: string | null;
  }): Promise<ApplicationRecord>;

  /** Assembles everything the readiness assessment needs, in one round trip. */
  loadSubmissionSnapshot(applicationId: string): Promise<ApplicationSubmissionSnapshot | null>;

  /**
   * Appends consent rows. Append is the only verb — the table is append-only at
   * the database layer (ADR-0005), and withdrawal is a new row with
   * isGranted=false, never an edit.
   */
  recordConsents(input: {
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
  }): Promise<void>;
}

export const APPLICATION_REPOSITORY = Symbol('ApplicationRepository');
