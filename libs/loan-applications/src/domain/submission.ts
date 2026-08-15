import { evaluate, type Expression, type Facts } from '@los/rules';
import type { WizardStep } from './wizard';

/**
 * Submission readiness.
 *
 * Answers one question — may this application be submitted? — and, when the
 * answer is no, exactly what is missing.
 *
 * Pure, so the customer portal can show the same list live as the API enforces
 * at submission. A customer discovering a missing document only when they press
 * Submit, after a twenty-minute form, is the difference between an abandoned
 * application and a completed one.
 */

export interface DocumentRequirement {
  id: string;
  documentType: string;
  name: string;
  isMandatory: boolean;
  appliesToPartyRole: string | null;
  /** Rule-engine expression; null means unconditionally required. */
  conditionExpression: unknown;
  maxAgeDays: number | null;
  minCount: number;
}

export interface UploadedDocument {
  documentType: string;
  status: string;
  /** Date on the document itself, used for the staleness check. */
  documentDate: Date | null;
}

export const BlockingIssueCode = {
  INCOMPLETE_STEPS: 'INCOMPLETE_STEPS',
  MISSING_DOCUMENT: 'MISSING_DOCUMENT',
  INSUFFICIENT_DOCUMENT_COUNT: 'INSUFFICIENT_DOCUMENT_COUNT',
  DOCUMENT_REJECTED: 'DOCUMENT_REJECTED',
  DOCUMENT_EXPIRED: 'DOCUMENT_EXPIRED',
  MISSING_CONSENT: 'MISSING_CONSENT',
  ELIGIBILITY_BLOCKED: 'ELIGIBILITY_BLOCKED',
  MISSING_COLLATERAL: 'MISSING_COLLATERAL',
  MISSING_GUARANTOR: 'MISSING_GUARANTOR',
} as const;
export type BlockingIssueCode = (typeof BlockingIssueCode)[keyof typeof BlockingIssueCode];

export interface BlockingIssue {
  code: BlockingIssueCode;
  message: string;
  /** Which wizard step the customer should return to. */
  stepId?: string;
  /** Machine-readable subject, e.g. the document type. */
  subject?: string;
}

/**
 * Consents that must be held before an application can be submitted.
 *
 * A credit bureau inquiry without recorded consent is a regulatory breach, not
 * a missing checkbox, so it is enforced here rather than trusted to the UI.
 */
export const REQUIRED_CONSENTS = [
  'PRIVACY_POLICY',
  'TERMS_OF_SERVICE',
  'CREDIT_BUREAU_INQUIRY',
] as const;

/**
 * Filters product document requirements down to the ones that actually apply.
 *
 * A Certificate of Employment is required only of employed applicants, an ITR
 * only of the self-employed, a marriage certificate only when married. Those
 * conditions are rule-engine expressions stored against the requirement, so the
 * list is derived rather than hard-coded per product.
 *
 * A requirement whose condition cannot be evaluated — because a fact is missing
 * — is **included**. Requiring a document that turns out to be unnecessary
 * costs the customer an upload; omitting one that was necessary means an
 * incomplete file reaching credit assessment.
 */
export function resolveApplicableDocuments(
  requirements: readonly DocumentRequirement[],
  facts: Facts,
): DocumentRequirement[] {
  return requirements.filter((requirement) => {
    if (!requirement.conditionExpression) return true;

    const result = evaluate(requirement.conditionExpression as Expression, facts);
    if (result.missingFacts.length > 0) return true;
    return result.passed;
  });
}

export interface SubmissionContext {
  /** Steps derived for this application's product. */
  steps: readonly WizardStep[];
  completedStepIds: readonly string[];
  documentRequirements: readonly DocumentRequirement[];
  uploadedDocuments: readonly UploadedDocument[];
  grantedConsentTypes: readonly string[];
  /** Facts for evaluating conditional requirements. */
  facts: Facts;
  requiresCollateral: boolean;
  collateralCount: number;
  requiresGuarantor: boolean;
  guarantorCount: number;
  /** Injected so staleness checks are deterministic in tests. */
  now?: Date;
}

export interface SubmissionReadiness {
  ready: boolean;
  issues: BlockingIssue[];
  /** Requirements that apply, so the UI can render a checklist. */
  applicableDocuments: DocumentRequirement[];
}

/** Document statuses that count as satisfying a requirement. */
const ACCEPTED_STATUSES = new Set(['UPLOADED', 'PROCESSING', 'PENDING_REVIEW', 'VERIFIED']);

/**
 * Assesses whether an application may be submitted.
 *
 * Every issue is reported, not just the first. Revealing blockers one at a time
 * turns submission into a guessing game, and each round trip is a chance for the
 * customer to give up.
 */
export function assessSubmissionReadiness(context: SubmissionContext): SubmissionReadiness {
  const issues: BlockingIssue[] = [];
  const now = context.now ?? new Date();

  // --- Wizard completeness ---------------------------------------------------
  // The REVIEW step is excluded: it is where the customer stands when they press
  // Submit, so requiring it to be complete first would be circular.
  const requiredSteps = context.steps.filter((step) => step.id !== 'REVIEW');
  const completed = new Set(context.completedStepIds);
  const outstanding = requiredSteps.filter((step) => !completed.has(step.id));

  for (const step of outstanding) {
    issues.push({
      code: BlockingIssueCode.INCOMPLETE_STEPS,
      message: `${step.label} is not finished.`,
      stepId: step.id,
    });
  }

  // --- Documents -------------------------------------------------------------
  const applicableDocuments = resolveApplicableDocuments(context.documentRequirements, context.facts);

  for (const requirement of applicableDocuments) {
    if (!requirement.isMandatory) continue;

    const matching = context.uploadedDocuments.filter(
      (document) => document.documentType === requirement.documentType,
    );

    const usable = matching.filter((document) => ACCEPTED_STATUSES.has(document.status));

    if (usable.length === 0) {
      // A document that was uploaded and rejected is a different problem from
      // one that was never provided, and it needs a different message.
      const wasRejected = matching.some((document) => document.status === 'REJECTED');
      issues.push({
        code: wasRejected ? BlockingIssueCode.DOCUMENT_REJECTED : BlockingIssueCode.MISSING_DOCUMENT,
        message: wasRejected
          ? `${requirement.name} was not accepted. Please upload a replacement.`
          : `${requirement.name} is required.`,
        stepId: 'DOCUMENTS',
        subject: requirement.documentType,
      });
      continue;
    }

    if (usable.length < requirement.minCount) {
      issues.push({
        code: BlockingIssueCode.INSUFFICIENT_DOCUMENT_COUNT,
        message: `${requirement.name}: ${requirement.minCount} needed, ${usable.length} provided.`,
        stepId: 'DOCUMENTS',
        subject: requirement.documentType,
      });
      continue;
    }

    // Staleness. A payslip older than three months is not evidence of current
    // income, so an expired document does not satisfy the requirement.
    if (requirement.maxAgeDays !== null) {
      const fresh = usable.filter((document) => {
        if (!document.documentDate) return true;
        const ageDays = (now.getTime() - document.documentDate.getTime()) / 86_400_000;
        return ageDays <= (requirement.maxAgeDays as number);
      });

      if (fresh.length < requirement.minCount) {
        issues.push({
          code: BlockingIssueCode.DOCUMENT_EXPIRED,
          message: `${requirement.name} is older than ${requirement.maxAgeDays} days. Please upload a current copy.`,
          stepId: 'DOCUMENTS',
          subject: requirement.documentType,
        });
      }
    }
  }

  // --- Consent ---------------------------------------------------------------
  const granted = new Set(context.grantedConsentTypes);
  for (const consent of REQUIRED_CONSENTS) {
    if (!granted.has(consent)) {
      issues.push({
        code: BlockingIssueCode.MISSING_CONSENT,
        message: `Consent is required: ${consent.replace(/_/g, ' ').toLowerCase()}.`,
        stepId: 'CONSENT',
        subject: consent,
      });
    }
  }

  // --- Structure -------------------------------------------------------------
  if (context.requiresCollateral && context.collateralCount === 0) {
    issues.push({
      code: BlockingIssueCode.MISSING_COLLATERAL,
      message: 'This product is secured and requires collateral details.',
      stepId: 'COLLATERAL',
    });
  }

  if (context.requiresGuarantor && context.guarantorCount === 0) {
    issues.push({
      code: BlockingIssueCode.MISSING_GUARANTOR,
      message: 'This product requires a guarantor.',
      stepId: 'PARTIES',
    });
  }

  return { ready: issues.length === 0, issues, applicableDocuments };
}

/**
 * Builds a human-facing application reference.
 *
 * Format: APP-YYYY-NNNNNN. The sequence is supplied by the caller from a
 * database sequence rather than generated here — deriving it from a count or a
 * timestamp would collide under concurrent submissions, and two applications
 * sharing a reference is the kind of defect that surfaces in a call centre.
 */
export function formatApplicationNumber(year: number, sequence: number): string {
  return `APP-${year}-${String(sequence).padStart(6, '0')}`;
}
