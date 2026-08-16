/**
 * Domain enumerations — the canonical definitions.
 *
 * These deliberately duplicate the enums Prisma generates. They have to: Prisma's
 * output lives in `@los/database`, which is `platform:node`, and the boundary
 * rules stop a browser bundle from importing it (ADR-0007). Without a shared
 * definition the three portals would each invent their own copy and drift.
 *
 * The duplication is not left to trust. `libs/database` — which can see both —
 * carries a compile-time assertion that each pair is structurally identical, so
 * adding a status to the schema without adding it here fails `nx typecheck`
 * rather than surfacing as an unstyled badge in production.
 *
 * Declared as `const` objects rather than TypeScript `enum`s: a const object is
 * erasable, works with `isolatedModules`, and produces a plain string union
 * instead of a reverse-mapped runtime object.
 */

// -----------------------------------------------------------------------------
// Semantic status intent
// -----------------------------------------------------------------------------

/**
 * How a status should read to a user, independent of which enum it came from.
 *
 * Defined once here so that "approved is green, overdue is red" is a single fact
 * about the platform rather than a decision each component re-makes. Mapping
 * lives beside the enums so a new status cannot be added without choosing one.
 */
export const StatusIntent = {
  /** Completed successfully. Green. */
  SUCCESS: 'success',
  /** Awaiting action or in progress. Amber. */
  PENDING: 'pending',
  /** Failed, rejected or overdue. Red. */
  DANGER: 'danger',
  /** Active and moving; informational. Blue. */
  INFO: 'info',
  /** Inert — draft, cancelled, expired. Grey. */
  NEUTRAL: 'neutral',
} as const;

export type StatusIntent = (typeof StatusIntent)[keyof typeof StatusIntent];

// -----------------------------------------------------------------------------
// Loan products
// -----------------------------------------------------------------------------

export const LoanProductCategory = {
  PERSONAL: 'PERSONAL',
  SALARY: 'SALARY',
  HOUSING: 'HOUSING',
  AUTO: 'AUTO',
  MOTORCYCLE: 'MOTORCYCLE',
} as const;
export type LoanProductCategory = (typeof LoanProductCategory)[keyof typeof LoanProductCategory];

export const InterestMethod = {
  REDUCING_BALANCE: 'REDUCING_BALANCE',
  FLAT: 'FLAT',
  DISCOUNTED: 'DISCOUNTED',
  SIMPLE_ACTUAL_365: 'SIMPLE_ACTUAL_365',
} as const;
export type InterestMethod = (typeof InterestMethod)[keyof typeof InterestMethod];

export const RepaymentFrequency = {
  WEEKLY: 'WEEKLY',
  BIWEEKLY: 'BIWEEKLY',
  SEMI_MONTHLY: 'SEMI_MONTHLY',
  MONTHLY: 'MONTHLY',
  QUARTERLY: 'QUARTERLY',
} as const;
export type RepaymentFrequency = (typeof RepaymentFrequency)[keyof typeof RepaymentFrequency];

/** Payment periods per year. Used to derive periodic rates from annual ones. */
export const PERIODS_PER_YEAR: Readonly<Record<RepaymentFrequency, number>> = {
  WEEKLY: 52,
  BIWEEKLY: 26,
  SEMI_MONTHLY: 24,
  MONTHLY: 12,
  QUARTERLY: 4,
};

export const ProductVersionStatus = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  ACTIVE: 'ACTIVE',
  RETIRED: 'RETIRED',
} as const;
export type ProductVersionStatus = (typeof ProductVersionStatus)[keyof typeof ProductVersionStatus];

// -----------------------------------------------------------------------------
// Applications
// -----------------------------------------------------------------------------

export const ApplicationStatus = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  KYC_REVIEW: 'KYC_REVIEW',
  DOCUMENT_REVIEW: 'DOCUMENT_REVIEW',
  CREDIT_ASSESSMENT: 'CREDIT_ASSESSMENT',
  MANUAL_REVIEW: 'MANUAL_REVIEW',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  CONDITIONALLY_APPROVED: 'CONDITIONALLY_APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
  OFFER_ACCEPTED: 'OFFER_ACCEPTED',
  CONTRACT_SIGNED: 'CONTRACT_SIGNED',
  DISBURSED: 'DISBURSED',
} as const;
export type ApplicationStatus = (typeof ApplicationStatus)[keyof typeof ApplicationStatus];

export interface StatusPresentation {
  readonly label: string;
  readonly intent: StatusIntent;
  /** Shown as help text or a tooltip; explains what the customer should expect. */
  readonly description: string;
}

export const APPLICATION_STATUS_PRESENTATION: Readonly<
  Record<ApplicationStatus, StatusPresentation>
> = {
  DRAFT: {
    label: 'Draft',
    intent: StatusIntent.NEUTRAL,
    description: 'Not yet submitted. You can continue where you left off.',
  },
  SUBMITTED: {
    label: 'Submitted',
    intent: StatusIntent.INFO,
    description: 'Received and queued for review.',
  },
  KYC_REVIEW: {
    label: 'Identity review',
    intent: StatusIntent.INFO,
    description: 'We are verifying your identity documents.',
  },
  DOCUMENT_REVIEW: {
    label: 'Document review',
    intent: StatusIntent.INFO,
    description: 'Your supporting documents are being checked.',
  },
  CREDIT_ASSESSMENT: {
    label: 'Credit assessment',
    intent: StatusIntent.INFO,
    description: 'We are assessing affordability and credit history.',
  },
  MANUAL_REVIEW: {
    label: 'Manual review',
    intent: StatusIntent.PENDING,
    description: 'A credit officer is reviewing your application personally.',
  },
  PENDING_APPROVAL: {
    label: 'Awaiting approval',
    intent: StatusIntent.PENDING,
    description: 'Awaiting sign-off from an approving officer.',
  },
  APPROVED: {
    label: 'Approved',
    intent: StatusIntent.SUCCESS,
    description: 'Approved. Review and accept your offer to continue.',
  },
  CONDITIONALLY_APPROVED: {
    label: 'Conditionally approved',
    intent: StatusIntent.PENDING,
    description: 'Approved subject to conditions you still need to satisfy.',
  },
  REJECTED: {
    label: 'Declined',
    intent: StatusIntent.DANGER,
    description: 'We were unable to approve this application.',
  },
  CANCELLED: {
    label: 'Cancelled',
    intent: StatusIntent.NEUTRAL,
    description: 'Withdrawn and no longer being processed.',
  },
  EXPIRED: {
    label: 'Expired',
    intent: StatusIntent.NEUTRAL,
    description: 'The offer lapsed before it was accepted.',
  },
  OFFER_ACCEPTED: {
    label: 'Offer accepted',
    intent: StatusIntent.SUCCESS,
    description: 'Offer accepted. Your contract is being prepared.',
  },
  CONTRACT_SIGNED: {
    label: 'Contract signed',
    intent: StatusIntent.SUCCESS,
    description: 'Signed. Funds are being released.',
  },
  DISBURSED: {
    label: 'Disbursed',
    intent: StatusIntent.SUCCESS,
    description: 'Funds have been released.',
  },
};

/**
 * Statuses that sit in a staff work queue.
 *
 * Mirrors the `loan_application_open_queue` partial index. Keeping the two in
 * step matters: if they diverge, the queue view silently stops using the index.
 */
export const OPEN_QUEUE_STATUSES: readonly ApplicationStatus[] = [
  ApplicationStatus.SUBMITTED,
  ApplicationStatus.KYC_REVIEW,
  ApplicationStatus.DOCUMENT_REVIEW,
  ApplicationStatus.CREDIT_ASSESSMENT,
  ApplicationStatus.MANUAL_REVIEW,
  ApplicationStatus.PENDING_APPROVAL,
];

/** Statuses from which no further progress is possible. */
export const TERMINAL_STATUSES: readonly ApplicationStatus[] = [
  ApplicationStatus.REJECTED,
  ApplicationStatus.CANCELLED,
  ApplicationStatus.EXPIRED,
  ApplicationStatus.DISBURSED,
];

export function isTerminalStatus(status: ApplicationStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export const ApplicationPartyRole = {
  PRIMARY_BORROWER: 'PRIMARY_BORROWER',
  CO_BORROWER: 'CO_BORROWER',
  GUARANTOR: 'GUARANTOR',
  SPOUSE_CONSENT: 'SPOUSE_CONSENT',
} as const;
export type ApplicationPartyRole = (typeof ApplicationPartyRole)[keyof typeof ApplicationPartyRole];

// -----------------------------------------------------------------------------
// Decisioning
// -----------------------------------------------------------------------------

export const DecisionOutcome = {
  APPROVE: 'APPROVE',
  DECLINE: 'DECLINE',
  REFER: 'REFER',
  CONDITIONAL_APPROVAL: 'CONDITIONAL_APPROVAL',
} as const;
export type DecisionOutcome = (typeof DecisionOutcome)[keyof typeof DecisionOutcome];

export const RiskGrade = {
  A: 'A',
  B: 'B',
  C: 'C',
  D: 'D',
  E: 'E',
} as const;
export type RiskGrade = (typeof RiskGrade)[keyof typeof RiskGrade];

export const RISK_GRADE_PRESENTATION: Readonly<
  Record<RiskGrade, { label: string; intent: StatusIntent; description: string }>
> = {
  A: { label: 'A — Very low', intent: StatusIntent.SUCCESS, description: 'Strong credit profile.' },
  B: { label: 'B — Low', intent: StatusIntent.SUCCESS, description: 'Sound credit profile.' },
  C: { label: 'C — Moderate', intent: StatusIntent.PENDING, description: 'Acceptable with standard pricing.' },
  D: { label: 'D — Elevated', intent: StatusIntent.PENDING, description: 'Elevated risk; priced accordingly.' },
  E: { label: 'E — High', intent: StatusIntent.DANGER, description: 'High risk; usually referred.' },
};

// -----------------------------------------------------------------------------
// KYC
// -----------------------------------------------------------------------------

export const KycStatus = {
  NOT_STARTED: 'NOT_STARTED',
  IN_PROGRESS: 'IN_PROGRESS',
  PENDING_REVIEW: 'PENDING_REVIEW',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
} as const;
export type KycStatus = (typeof KycStatus)[keyof typeof KycStatus];

export const KYC_STATUS_PRESENTATION: Readonly<Record<KycStatus, StatusPresentation>> = {
  NOT_STARTED: { label: 'Not started', intent: StatusIntent.NEUTRAL, description: 'Identity verification has not begun.' },
  IN_PROGRESS: { label: 'In progress', intent: StatusIntent.INFO, description: 'Verification underway.' },
  PENDING_REVIEW: { label: 'Pending review', intent: StatusIntent.PENDING, description: 'Awaiting a compliance officer.' },
  VERIFIED: { label: 'Verified', intent: StatusIntent.SUCCESS, description: 'Identity confirmed.' },
  REJECTED: { label: 'Rejected', intent: StatusIntent.DANGER, description: 'Identity could not be confirmed.' },
  EXPIRED: { label: 'Expired', intent: StatusIntent.NEUTRAL, description: 'Verification lapsed and must be refreshed.' },
};

// -----------------------------------------------------------------------------
// Documents
// -----------------------------------------------------------------------------

export const DocumentStatus = {
  PENDING_UPLOAD: 'PENDING_UPLOAD',
  UPLOADED: 'UPLOADED',
  PROCESSING: 'PROCESSING',
  PENDING_REVIEW: 'PENDING_REVIEW',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
  REPLACED: 'REPLACED',
  EXPIRED: 'EXPIRED',
} as const;
export type DocumentStatus = (typeof DocumentStatus)[keyof typeof DocumentStatus];

export const DOCUMENT_STATUS_PRESENTATION: Readonly<Record<DocumentStatus, StatusPresentation>> = {
  PENDING_UPLOAD: { label: 'Not uploaded', intent: StatusIntent.NEUTRAL, description: 'Still required.' },
  UPLOADED: { label: 'Uploaded', intent: StatusIntent.INFO, description: 'Received; not yet checked.' },
  PROCESSING: { label: 'Processing', intent: StatusIntent.INFO, description: 'Being scanned and read.' },
  PENDING_REVIEW: { label: 'Pending review', intent: StatusIntent.PENDING, description: 'Awaiting a reviewer.' },
  VERIFIED: { label: 'Verified', intent: StatusIntent.SUCCESS, description: 'Accepted.' },
  REJECTED: { label: 'Rejected', intent: StatusIntent.DANGER, description: 'Not accepted; please replace it.' },
  REPLACED: { label: 'Replaced', intent: StatusIntent.NEUTRAL, description: 'Superseded by a newer upload.' },
  EXPIRED: { label: 'Expired', intent: StatusIntent.NEUTRAL, description: 'Too old to serve as evidence.' },
};

// -----------------------------------------------------------------------------
// Approvals
// -----------------------------------------------------------------------------

export const ApprovalRequestStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  ESCALATED: 'ESCALATED',
  CANCELLED: 'CANCELLED',
} as const;
export type ApprovalRequestStatus =
  (typeof ApprovalRequestStatus)[keyof typeof ApprovalRequestStatus];

export const ApprovalActionType = {
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  RETURN: 'RETURN',
  DELEGATE: 'DELEGATE',
  COMMENT: 'COMMENT',
} as const;
export type ApprovalActionType = (typeof ApprovalActionType)[keyof typeof ApprovalActionType];

// -----------------------------------------------------------------------------
// Identity
// -----------------------------------------------------------------------------

export const StaffStatus = {
  INVITED: 'INVITED',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  DISABLED: 'DISABLED',
} as const;
export type StaffStatus = (typeof StaffStatus)[keyof typeof StaffStatus];

export const STAFF_STATUS_PRESENTATION: Readonly<Record<StaffStatus, StatusPresentation>> = {
  INVITED: {
    label: 'Invited',
    intent: StatusIntent.PENDING,
    description: 'Account created; the person has not signed in yet.',
  },
  ACTIVE: { label: 'Active', intent: StatusIntent.SUCCESS, description: 'May sign in and work.' },
  SUSPENDED: {
    label: 'Suspended',
    intent: StatusIntent.DANGER,
    description: 'Sign-in blocked pending review. Reversible.',
  },
  DISABLED: {
    label: 'Disabled',
    intent: StatusIntent.NEUTRAL,
    description: 'Left the institution. Retained so historic records stay readable.',
  },
};

// -----------------------------------------------------------------------------
// Notifications
// -----------------------------------------------------------------------------

export const NotificationChannel = {
  EMAIL: 'EMAIL',
  SMS: 'SMS',
  PUSH: 'PUSH',
  IN_APP: 'IN_APP',
} as const;
export type NotificationChannel = (typeof NotificationChannel)[keyof typeof NotificationChannel];

// -----------------------------------------------------------------------------
// Administrative change control
//
// Every change to platform configuration is proposed, then applied by somebody
// other than its author. These enums drive both halves of that queue.
// -----------------------------------------------------------------------------

export const AdminChangeStatus = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPLIED: 'APPLIED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'WITHDRAWN',
} as const;
export type AdminChangeStatus = (typeof AdminChangeStatus)[keyof typeof AdminChangeStatus];

export const ADMIN_CHANGE_STATUS_PRESENTATION: Readonly<
  Record<AdminChangeStatus, StatusPresentation>
> = {
  DRAFT: {
    label: 'Draft',
    intent: StatusIntent.NEUTRAL,
    description: 'Being prepared. Still editable by its author.',
  },
  PENDING_APPROVAL: {
    label: 'Awaiting approval',
    intent: StatusIntent.PENDING,
    description: 'Frozen, waiting for someone other than its author to decide.',
  },
  APPLIED: {
    label: 'Applied',
    intent: StatusIntent.SUCCESS,
    description: 'Approved and written through to the configuration.',
  },
  REJECTED: {
    label: 'Rejected',
    intent: StatusIntent.DANGER,
    description: 'Declined by the approver. Nothing was changed.',
  },
  WITHDRAWN: {
    label: 'Withdrawn',
    intent: StatusIntent.NEUTRAL,
    description: 'Retracted by its author before a decision.',
  },
};

export const AdminChangeEntity = {
  STAFF_USER: 'STAFF_USER',
  ROLE: 'ROLE',
  BRANCH: 'BRANCH',
  APPROVAL_MATRIX: 'APPROVAL_MATRIX',
  NOTIFICATION_TEMPLATE: 'NOTIFICATION_TEMPLATE',
} as const;
export type AdminChangeEntity = (typeof AdminChangeEntity)[keyof typeof AdminChangeEntity];

export const ADMIN_CHANGE_ENTITY_LABEL: Readonly<Record<AdminChangeEntity, string>> = {
  STAFF_USER: 'Staff member',
  ROLE: 'Role',
  BRANCH: 'Branch',
  APPROVAL_MATRIX: 'Approval authority',
  NOTIFICATION_TEMPLATE: 'Notification template',
};

export const AdminChangeOperation = {
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
} as const;
export type AdminChangeOperation = (typeof AdminChangeOperation)[keyof typeof AdminChangeOperation];
