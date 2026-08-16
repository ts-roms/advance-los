import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiErrorCode, ApplicationStatus, Money } from '@los/shared';
import { ProductCatalogueService } from '@los/loan-products';
import { validateQuoteRequest } from '@los/loan-products';
import { PERMISSIONS, hasPermission, type AuthSubject } from '@los/permissions';
import {
  APPLICATION_REPOSITORY,
  type ApplicationQueueFilter,
  type ApplicationQueueRow,
  type ApplicationRecord,
  type ApplicationRepository,
  type ApplicationStaffDetail,
  type Paginated,
} from '../domain/ports';
import { findConsentDocument, listConsentDocuments } from '../domain/consent-documents';
import { assertTransition, isCustomerEditable, InvalidStatusTransitionError } from '../domain/status';
import { assessSubmissionReadiness, type SubmissionReadiness } from '../domain/submission';
import { annotateProgress, deriveWizardSteps, type WizardStep } from '../domain/wizard';

export interface ApplicationView {
  application: ApplicationRecord;
  product: { code: string; name: string; category: string };
  steps: { step: WizardStep; state: string; navigable: boolean }[];
  readiness: SubmissionReadiness;
  editable: boolean;
}

/**
 * Origination use cases.
 *
 * Orchestration: it resolves the product version, delegates every rule to the
 * pure domain functions, and persists through the repository port. The
 * interesting decisions — which steps apply, whether a transition is legal,
 * whether the file is complete — all live in `../domain/` and are unit-tested
 * without a database.
 */
@Injectable()
export class ApplicationService {
  constructor(
    @Inject(APPLICATION_REPOSITORY) private readonly applications: ApplicationRepository,
    private readonly catalogue: ProductCatalogueService,
  ) {}

  /**
   * Starts a draft application.
   *
   * The requested amount and term are validated against the product *before*
   * anything is written. Persisting an application that could never be quoted
   * would put a file into the queue that no officer can act on.
   *
   * The resolved version id is pinned onto the application and never repointed —
   * ADR-0004. A later product version cannot silently re-price this file.
   */
  async createDraft(input: {
    productCode: string;
    customerId: string;
    requestedAmount: string;
    requestedTermMonths: number;
    purpose?: string | null;
    branchId?: string | null;
    channel?: string;
    createdByStaffId?: string | null;
  }): Promise<ApplicationView> {
    const version = await this.catalogue.getEffectiveVersion(input.productCode);

    const validation = validateQuoteRequest(version.terms, {
      amount: Money.of(input.requestedAmount, version.terms.currency),
      termMonths: input.requestedTermMonths,
    });

    if (!validation.valid) {
      throw new UnprocessableEntityException({
        code: ApiErrorCode.APPLICATION_VALIDATION_ERROR,
        message: 'The requested amount or term is outside what this product offers.',
        errors: validation.errors,
      });
    }

    const application = await this.applications.create({
      productVersionId: version.versionId,
      customerId: input.customerId,
      branchId: input.branchId ?? null,
      requestedAmount: input.requestedAmount,
      requestedTermMonths: input.requestedTermMonths,
      currency: version.terms.currency,
      purpose: input.purpose ?? null,
      channel: input.channel ?? 'CUSTOMER_PORTAL',
      createdByStaffId: input.createdByStaffId ?? null,
    });

    return this.view(application);
  }

  async get(applicationId: string): Promise<ApplicationView> {
    const application = await this.applications.findById(applicationId);
    if (!application) {
      throw new NotFoundException({
        code: ApiErrorCode.APPLICATION_NOT_FOUND,
        message: 'Application not found.',
      });
    }
    return this.view(application);
  }

  /** The wizard view plus the staff-only detail, in one round trip each. */
  async getWithDetail(
    applicationId: string,
  ): Promise<{ view: ApplicationView; detail: ApplicationStaffDetail | null }> {
    const [view, detail] = await Promise.all([
      this.get(applicationId),
      this.applications.staffDetail(applicationId),
    ]);
    return { view, detail };
  }

  async listForCustomer(customerId: string): Promise<ApplicationRecord[]> {
    return this.applications.listForCustomer(customerId);
  }

  /**
   * The staff work queue.
   *
   * The caller's branch scope is resolved here rather than in the controller,
   * so every route reaching the queue gets the same answer. A subject without
   * the all-branches permission and without a branch of their own sees nothing:
   * "no branch" is not "every branch" (ADR-0005's sibling rule in
   * `isWithinBranchScope`), and defaulting it to unrestricted would hand an
   * unscoped service account the whole loan book.
   */
  async queue(
    subject: AuthSubject,
    filter: Omit<ApplicationQueueFilter, 'branchScope'>,
  ): Promise<Paginated<ApplicationQueueRow>> {
    const seesAllBranches = hasPermission(subject, PERMISSIONS.APPLICATION_READ_ALL_BRANCHES);

    if (!seesAllBranches && subject.branchId == null) {
      return {
        items: [],
        page: filter.page,
        pageSize: filter.pageSize,
        total: 0,
        totalPages: 1,
      };
    }

    return this.applications.queue({
      ...filter,
      branchScope: seesAllBranches ? null : subject.branchId,
    });
  }

  /**
   * Saves wizard progress.
   *
   * Refuses on anything but a draft. Once submitted, the application is evidence
   * a credit decision will rest on, and letting income be amended after an
   * analyst has started would invalidate the assessment without anyone noticing.
   */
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
  ): Promise<ApplicationView> {
    const existing = await this.applications.findById(applicationId);
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.APPLICATION_NOT_FOUND,
        message: 'Application not found.',
      });
    }

    if (!isCustomerEditable(existing.status)) {
      throw new ConflictException({
        code: ApiErrorCode.APPLICATION_NOT_EDITABLE,
        message: `This application is ${existing.status.toLowerCase().replace(/_/g, ' ')} and can no longer be edited.`,
      });
    }

    // Amount and term are re-validated: they are the two fields a customer can
    // change late in the wizard, and an out-of-range value must not be saved
    // only to fail at submission.
    if (input.requestedAmount !== undefined || input.requestedTermMonths !== undefined) {
      const version = await this.catalogue.quoteForVersion({
        versionId: existing.productVersionId,
        amount: input.requestedAmount ?? existing.requestedAmount,
        termMonths: input.requestedTermMonths ?? existing.requestedTermMonths,
      }).catch((error: unknown) => {
        throw new UnprocessableEntityException({
          code: ApiErrorCode.APPLICATION_VALIDATION_ERROR,
          message: error instanceof Error ? error.message : 'Invalid amount or term.',
        });
      });
      void version;
    }

    const updated = await this.applications.saveDraft(applicationId, input);
    return this.view(updated);
  }

  /** The consent documents in force, for the UI to present before capture. */
  consentDocuments() {
    return listConsentDocuments();
  }

  /**
   * Records the customer's consent against an application.
   *
   * Each row carries the version and hash of the exact text presented, so "the
   * customer agreed" remains provable after the policy text changes. Capture is
   * refused once the application has left DRAFT — consent gathered after
   * submission would postdate the processing it is supposed to authorise.
   */
  async grantConsents(
    applicationId: string,
    input: {
      consentTypes: string[];
      ipAddress?: string | null;
      userAgent?: string | null;
      channel?: string;
    },
  ): Promise<{ granted: string[] }> {
    const application = await this.applications.findById(applicationId);
    if (!application) {
      throw new NotFoundException({
        code: ApiErrorCode.APPLICATION_NOT_FOUND,
        message: 'Application not found.',
      });
    }

    if (!isCustomerEditable(application.status)) {
      throw new ConflictException({
        code: ApiErrorCode.APPLICATION_NOT_EDITABLE,
        message: 'Consent can only be captured while the application is a draft.',
      });
    }

    if (!application.primaryCustomerId) {
      throw new ConflictException({
        code: ApiErrorCode.APPLICATION_VALIDATION_ERROR,
        message: 'This application has no primary borrower to consent.',
      });
    }

    const entries = input.consentTypes.map((type) => {
      const document = findConsentDocument(type);
      if (!document) {
        // An unknown type is a client defect, and recording it would create a
        // consent row that proves agreement to nothing.
        throw new UnprocessableEntityException({
          code: ApiErrorCode.APPLICATION_VALIDATION_ERROR,
          message: `Unknown consent type: ${type}.`,
        });
      }
      return {
        type: document.type,
        documentVersion: document.version,
        documentHash: document.hash,
        isGranted: true,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        channel: input.channel ?? 'STAFF_PORTAL',
      };
    });

    await this.applications.recordConsents({
      applicationId,
      customerId: application.primaryCustomerId,
      entries,
    });

    return { granted: entries.map((entry) => entry.type) };
  }

  /**
   * Submits the application.
   *
   * Readiness is assessed against persisted state, never against what the client
   * says is complete. A client that has been tampered with, or is simply out of
   * date, must not be able to push an incomplete file into the credit queue.
   */
  async submit(
    applicationId: string,
    actor: { staffId?: string | null; customerId?: string | null; correlationId?: string | null },
  ): Promise<{ application: ApplicationRecord; readiness: SubmissionReadiness }> {
    const snapshot = await this.applications.loadSubmissionSnapshot(applicationId);
    if (!snapshot) {
      throw new NotFoundException({
        code: ApiErrorCode.APPLICATION_NOT_FOUND,
        message: 'Application not found.',
      });
    }

    const { application } = snapshot;

    try {
      assertTransition(application.status, ApplicationStatus.SUBMITTED);
    } catch (error) {
      if (error instanceof InvalidStatusTransitionError) {
        throw new ConflictException({
          code: ApiErrorCode.INVALID_STATUS_TRANSITION,
          message: error.message,
        });
      }
      throw error;
    }

    const version = await this.catalogue.quoteForVersion({
      versionId: application.productVersionId,
      amount: application.requestedAmount,
      termMonths: application.requestedTermMonths,
    });

    const steps = deriveWizardSteps(
      {
        category: version.version.product.category,
        requiresCollateral: version.version.structure.requiresCollateral,
        requiresGuarantor: version.version.structure.requiresGuarantor,
        allowsCoBorrower: version.version.structure.allowsCoBorrower,
        maxCoBorrowers: version.version.structure.maxCoBorrowers,
        allowsTrancheDisbursement: version.version.structure.allowsTrancheDisbursement,
        disburseToDealer: version.version.structure.disburseToDealer,
      },
      {
        civilStatus: snapshot.facts['civilStatus'] as string | null,
        isSelfEmployed: ['SELF_EMPLOYED', 'BUSINESS_OWNER', 'FREELANCE'].includes(
          String(snapshot.facts['employmentType']),
        ),
      },
    );

    const readiness = assessSubmissionReadiness({
      steps,
      completedStepIds: application.completedSteps,
      documentRequirements: snapshot.documentRequirements,
      uploadedDocuments: snapshot.uploadedDocuments,
      grantedConsentTypes: snapshot.grantedConsentTypes,
      facts: snapshot.facts,
      requiresCollateral: version.version.structure.requiresCollateral,
      collateralCount: snapshot.collateralCount,
      requiresGuarantor: version.version.structure.requiresGuarantor,
      guarantorCount: snapshot.guarantorCount,
    });

    if (!readiness.ready) {
      throw new UnprocessableEntityException({
        code: ApiErrorCode.INCOMPLETE_APPLICATION,
        message: 'This application is not ready to submit.',
        errors: readiness.issues.map((issue) => ({
          field: issue.stepId ?? 'application',
          code: issue.code,
          message: issue.message,
        })),
      });
    }

    const submitted = await this.applications.transitionStatus({
      applicationId,
      from: application.status,
      to: ApplicationStatus.SUBMITTED,
      actorStaffId: actor.staffId ?? null,
      actorCustomerId: actor.customerId ?? null,
      reason: 'Submitted for assessment.',
      correlationId: actor.correlationId ?? null,
    });

    return { application: submitted, readiness };
  }

  /** Assembles the wizard, progress and readiness view for an application. */
  private async view(application: ApplicationRecord): Promise<ApplicationView> {
    const resolved = await this.catalogue.quoteForVersion({
      versionId: application.productVersionId,
      amount: application.requestedAmount,
      termMonths: application.requestedTermMonths,
    });

    const snapshot = await this.applications.loadSubmissionSnapshot(application.id);

    const steps = deriveWizardSteps(
      {
        category: resolved.version.product.category,
        requiresCollateral: resolved.version.structure.requiresCollateral,
        requiresGuarantor: resolved.version.structure.requiresGuarantor,
        allowsCoBorrower: resolved.version.structure.allowsCoBorrower,
        maxCoBorrowers: resolved.version.structure.maxCoBorrowers,
        allowsTrancheDisbursement: resolved.version.structure.allowsTrancheDisbursement,
        disburseToDealer: resolved.version.structure.disburseToDealer,
      },
      {
        civilStatus: (snapshot?.facts['civilStatus'] as string | null) ?? null,
        isSelfEmployed: ['SELF_EMPLOYED', 'BUSINESS_OWNER', 'FREELANCE'].includes(
          String(snapshot?.facts['employmentType']),
        ),
      },
    );

    const readiness = snapshot
      ? assessSubmissionReadiness({
          steps,
          completedStepIds: application.completedSteps,
          documentRequirements: snapshot.documentRequirements,
          uploadedDocuments: snapshot.uploadedDocuments,
          grantedConsentTypes: snapshot.grantedConsentTypes,
          facts: snapshot.facts,
          requiresCollateral: resolved.version.structure.requiresCollateral,
          collateralCount: snapshot.collateralCount,
          requiresGuarantor: resolved.version.structure.requiresGuarantor,
          guarantorCount: snapshot.guarantorCount,
        })
      : { ready: false, issues: [], applicableDocuments: [] };

    return {
      application,
      product: {
        code: resolved.version.product.code,
        name: resolved.version.product.name,
        category: resolved.version.product.category,
      },
      steps: annotateProgress(steps, application.completedSteps),
      readiness,
      editable: isCustomerEditable(application.status),
    };
  }
}
