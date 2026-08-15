import { ApplicationStatus } from '@los/shared';

/**
 * The application lifecycle, as an explicit state machine.
 *
 * Without one, transition rules end up scattered across controllers as ad-hoc
 * `if (status === ...)` checks, and the set of legal moves exists only in
 * whoever last touched the code. The consequences are concrete: an application
 * gets approved twice, a rejected file is quietly reopened and disbursed, or a
 * customer edits an application that is already with a credit analyst.
 *
 * Every transition is declared here, and `assertTransition` is the only way an
 * application's status changes.
 */

/**
 * Legal transitions, keyed by the status being left.
 *
 * Read the empty arrays as deliberate: REJECTED, CANCELLED and DISBURSED are
 * terminal. Reversing a decline is not a status change — it is a new
 * application, so that the original decision and its reasons remain intact.
 */
const TRANSITIONS: Readonly<Record<ApplicationStatus, readonly ApplicationStatus[]>> = {
  DRAFT: [ApplicationStatus.SUBMITTED, ApplicationStatus.CANCELLED],

  SUBMITTED: [
    ApplicationStatus.KYC_REVIEW,
    ApplicationStatus.DOCUMENT_REVIEW,
    ApplicationStatus.CANCELLED,
    // Screening can decline outright — a sanctions hit does not need an
    // affordability assessment first.
    ApplicationStatus.REJECTED,
  ],

  KYC_REVIEW: [
    ApplicationStatus.DOCUMENT_REVIEW,
    ApplicationStatus.MANUAL_REVIEW,
    ApplicationStatus.REJECTED,
    ApplicationStatus.CANCELLED,
  ],

  DOCUMENT_REVIEW: [
    ApplicationStatus.CREDIT_ASSESSMENT,
    // Back to the customer when a document is rejected and must be replaced.
    ApplicationStatus.SUBMITTED,
    ApplicationStatus.MANUAL_REVIEW,
    ApplicationStatus.REJECTED,
    ApplicationStatus.CANCELLED,
  ],

  CREDIT_ASSESSMENT: [
    ApplicationStatus.PENDING_APPROVAL,
    ApplicationStatus.MANUAL_REVIEW,
    ApplicationStatus.REJECTED,
    ApplicationStatus.CANCELLED,
  ],

  MANUAL_REVIEW: [
    ApplicationStatus.CREDIT_ASSESSMENT,
    ApplicationStatus.PENDING_APPROVAL,
    ApplicationStatus.DOCUMENT_REVIEW,
    ApplicationStatus.REJECTED,
    ApplicationStatus.CANCELLED,
  ],

  PENDING_APPROVAL: [
    ApplicationStatus.APPROVED,
    ApplicationStatus.CONDITIONALLY_APPROVED,
    ApplicationStatus.REJECTED,
    // Returned for more information.
    ApplicationStatus.MANUAL_REVIEW,
    ApplicationStatus.CANCELLED,
  ],

  APPROVED: [
    ApplicationStatus.OFFER_ACCEPTED,
    ApplicationStatus.EXPIRED,
    ApplicationStatus.CANCELLED,
  ],

  CONDITIONALLY_APPROVED: [
    // Becomes a clean approval once every blocking condition is satisfied.
    ApplicationStatus.APPROVED,
    ApplicationStatus.OFFER_ACCEPTED,
    ApplicationStatus.EXPIRED,
    ApplicationStatus.REJECTED,
    ApplicationStatus.CANCELLED,
  ],

  OFFER_ACCEPTED: [ApplicationStatus.CONTRACT_SIGNED, ApplicationStatus.EXPIRED, ApplicationStatus.CANCELLED],

  CONTRACT_SIGNED: [ApplicationStatus.DISBURSED, ApplicationStatus.CANCELLED],

  // Terminal.
  REJECTED: [],
  CANCELLED: [],
  EXPIRED: [],
  DISBURSED: [],
};

export function allowedTransitionsFrom(status: ApplicationStatus): readonly ApplicationStatus[] {
  return TRANSITIONS[status] ?? [];
}

export function canTransition(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return allowedTransitionsFrom(from).includes(to);
}

export class InvalidStatusTransitionError extends Error {
  readonly code = 'INVALID_STATUS_TRANSITION';

  constructor(
    readonly from: ApplicationStatus,
    readonly to: ApplicationStatus,
  ) {
    const allowed = allowedTransitionsFrom(from);
    super(
      allowed.length === 0
        ? `An application in ${from} is final and cannot move to ${to}.`
        : `An application cannot move from ${from} to ${to}. Allowed: ${allowed.join(', ')}.`,
    );
    this.name = 'InvalidStatusTransitionError';
  }
}

/** Throws unless the move is legal. The only sanctioned way to change status. */
export function assertTransition(from: ApplicationStatus, to: ApplicationStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidStatusTransitionError(from, to);
  }
}

/**
 * Whether the customer may still edit.
 *
 * Only in DRAFT. Once submitted the application is evidence a credit decision
 * will rest on, and letting a customer amend income after an analyst has begun
 * would invalidate the assessment silently.
 */
export function isCustomerEditable(status: ApplicationStatus): boolean {
  return status === ApplicationStatus.DRAFT;
}

/** Whether the application is waiting on the institution rather than the customer. */
export function isWithInstitution(status: ApplicationStatus): boolean {
  return (
    status === ApplicationStatus.SUBMITTED ||
    status === ApplicationStatus.KYC_REVIEW ||
    status === ApplicationStatus.DOCUMENT_REVIEW ||
    status === ApplicationStatus.CREDIT_ASSESSMENT ||
    status === ApplicationStatus.MANUAL_REVIEW ||
    status === ApplicationStatus.PENDING_APPROVAL
  );
}

/** Whether a decision has been reached, favourable or not. */
export function isDecided(status: ApplicationStatus): boolean {
  return (
    status === ApplicationStatus.APPROVED ||
    status === ApplicationStatus.CONDITIONALLY_APPROVED ||
    status === ApplicationStatus.REJECTED
  );
}
