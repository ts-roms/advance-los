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

/**
 * A row in the staff work queue.
 *
 * Deliberately not `ApplicationRecord`: a queue needs the applicant's name and
 * the product's, which the record does not carry, and it does not need the
 * wizard state, which is the bulk of the record. Returning the full record for
 * every row would mean loading draft blobs to render a table.
 */
export interface ApplicationQueueRow {
  id: string;
  applicationNumber: string;
  status: ApplicationStatus;
  productCode: string;
  productName: string;
  applicantName: string | null;
  requestedAmount: string;
  requestedTermMonths: number;
  currency: string;
  branchId: string | null;
  assignedToStaffId: string | null;
  assignedToName: string | null;
  createdAt: Date;
  submittedAt: Date | null;
}

export interface ApplicationQueueFilter {
  statuses?: ApplicationStatus[];
  productCode?: string;
  /** A staff id, or 'UNASSIGNED' for the pool nobody has picked up. */
  assignment?: string | 'UNASSIGNED';
  /** Matches an application number or the applicant's name. */
  search?: string;

  /**
   * The branch the caller may see, or null for every branch.
   *
   * Applied as a *filter*, never as a post-query check. Filtering a page after
   * it is fetched returns short pages and a total that does not match what the
   * caller can see — the paging is then wrong in a way that looks like missing
   * data.
   */
  branchScope: string | null;

  page: number;
  pageSize: number;
  /** A work queue is worked oldest-first; newest is for looking something up. */
  sort: 'OLDEST' | 'NEWEST';
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/**
 * The parts of an application a staff detail screen needs that the wizard view
 * does not carry: who is applying, what was approved, what has been booked, and
 * how it got here.
 */
export interface ApplicationStaffDetail {
  applicant: {
    id: string;
    customerNumber: string;
    fullName: string;
    email: string;
    mobileNumber: string;
    kycStatus: string;
  } | null;
  approvedAmount: string | null;
  approvedTermMonths: number | null;
  offerExpiresAt: Date | null;
  assignedToName: string | null;
  /** Present once the offer is accepted, so the screen knows which act is next. */
  contract: { id: string; contractNumber: string; status: string } | null;
  loanAccount: { id: string; loanNumber: string; status: string } | null;
  history: {
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    actorName: string | null;
    at: Date;
  }[];
}

export interface ApplicationRepository {
  create(input: CreateApplicationInput): Promise<ApplicationRecord>;

  /** The staff work queue, filtered and paginated. */
  queue(filter: ApplicationQueueFilter): Promise<Paginated<ApplicationQueueRow>>;

  /** Everything the staff detail screen needs beyond the wizard view. */
  staffDetail(applicationId: string): Promise<ApplicationStaffDetail | null>;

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
