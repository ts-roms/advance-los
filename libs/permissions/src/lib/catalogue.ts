/**
 * The permission catalogue and the roles built from it.
 *
 * This file is the source of truth for what capabilities exist. The database
 * `permission` and `role` tables are *seeded* from here, rather than the other
 * way round, for two reasons:
 *
 * - A permission code referenced in a guard must exist. If the catalogue lived
 *   only in the database, a typo in `@RequirePermissions('loan.aprove')` would
 *   fail closed at runtime, in production, on the one request that mattered.
 *   Here it fails at compile time.
 * - The grid an administrator edits in the admin portal has to be enumerable.
 *
 * What administrators *can* change without a deployment is which roles hold
 * which permissions, and the approval thresholds — those live in the database
 * and are seeded from the defaults below.
 */

// -----------------------------------------------------------------------------
// Permissions
// -----------------------------------------------------------------------------

export const PERMISSIONS = {
  // --- Customer -------------------------------------------------------------
  CUSTOMER_READ: 'customer.read',
  CUSTOMER_CREATE: 'customer.create',
  CUSTOMER_UPDATE: 'customer.update',
  /** Decrypt and view a full government ID or bank account number. */
  CUSTOMER_READ_SENSITIVE: 'customer.read_sensitive',
  CUSTOMER_SUSPEND: 'customer.suspend',

  // --- KYC ------------------------------------------------------------------
  KYC_READ: 'kyc.read',
  KYC_REVIEW: 'kyc.review',
  KYC_APPROVE: 'kyc.approve',
  KYC_REJECT: 'kyc.reject',
  KYC_OVERRIDE: 'kyc.override',

  // --- Applications ---------------------------------------------------------
  APPLICATION_READ: 'application.read',
  APPLICATION_CREATE: 'application.create',
  APPLICATION_UPDATE: 'application.update',
  APPLICATION_SUBMIT: 'application.submit',
  APPLICATION_ASSIGN: 'application.assign',
  APPLICATION_CANCEL: 'application.cancel',
  /** See applications outside one's own branch. */
  APPLICATION_READ_ALL_BRANCHES: 'application.read_all_branches',

  // --- Documents ------------------------------------------------------------
  DOCUMENT_READ: 'document.read',
  DOCUMENT_UPLOAD: 'document.upload',
  DOCUMENT_VERIFY: 'document.verify',
  DOCUMENT_REJECT: 'document.reject',
  DOCUMENT_DOWNLOAD: 'document.download',

  // --- Credit ---------------------------------------------------------------
  CREDIT_READ: 'credit.read',
  CREDIT_ASSESS: 'credit.assess',
  CREDIT_DECIDE: 'credit.decide',
  /** Record a decision that contradicts the automated policy outcome. */
  CREDIT_OVERRIDE: 'credit.override',
  CREDIT_BUREAU_INQUIRE: 'credit.bureau_inquire',

  // --- Approvals ------------------------------------------------------------
  APPROVAL_READ: 'approval.read',
  APPROVAL_ACT: 'approval.act',
  APPROVAL_DELEGATE: 'approval.delegate',
  APPROVAL_WAIVE_CONDITION: 'approval.waive_condition',

  // --- Collateral -----------------------------------------------------------
  COLLATERAL_READ: 'collateral.read',
  COLLATERAL_UPDATE: 'collateral.update',
  COLLATERAL_VALUE: 'collateral.value',
  COLLATERAL_VERIFY_TITLE: 'collateral.verify_title',

  // --- Disbursement ---------------------------------------------------------
  DISBURSEMENT_READ: 'disbursement.read',
  DISBURSEMENT_PREPARE: 'disbursement.prepare',
  DISBURSEMENT_RELEASE: 'disbursement.release',

  // --- Loans and payments ---------------------------------------------------
  LOAN_READ: 'loan.read',
  LOAN_RESTRUCTURE: 'loan.restructure',
  PAYMENT_READ: 'payment.read',
  PAYMENT_POST: 'payment.post',
  PAYMENT_REVERSE: 'payment.reverse',
  PENALTY_WAIVE: 'penalty.waive',

  // --- Collections ----------------------------------------------------------
  COLLECTION_READ: 'collection.read',
  COLLECTION_ACT: 'collection.act',
  COLLECTION_ASSIGN: 'collection.assign',

  // --- Administration -------------------------------------------------------
  PRODUCT_READ: 'product.read',
  PRODUCT_CREATE: 'product.create',
  PRODUCT_UPDATE: 'product.update',
  PRODUCT_APPROVE: 'product.approve',
  POLICY_READ: 'policy.read',
  POLICY_UPDATE: 'policy.update',
  POLICY_APPROVE: 'policy.approve',
  APPROVAL_MATRIX_MANAGE: 'approval_matrix.manage',
  USER_READ: 'user.read',
  USER_MANAGE: 'user.manage',
  ROLE_MANAGE: 'role.manage',
  BRANCH_MANAGE: 'branch.manage',
  NOTIFICATION_TEMPLATE_MANAGE: 'notification_template.manage',
  /**
   * Approve an administrative change request raised under one of the `*_MANAGE`
   * permissions above.
   *
   * Deliberately its own capability rather than a re-use of the permission that
   * raised the request. Every `*_MANAGE` permission sits with the administrator,
   * so checking a change against the same permission would let the one account
   * that can grant `disbursement.release` also be the account that approves the
   * grant — the circularity the ADMIN role's own description rules out. This
   * mirrors `PRODUCT_APPROVE`, which sits with the Risk Officer for the same
   * reason, and it is held by nobody who holds `role.manage`.
   */
  ADMIN_CHANGE_APPROVE: 'admin_change.approve',

  // --- Oversight ------------------------------------------------------------
  AUDIT_READ: 'audit.read',
  REPORT_READ: 'report.read',
  REPORT_EXPORT: 'report.export',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(PERMISSIONS);

/** Splits `customer.read_sensitive` into its resource and action halves. */
export function parsePermission(permission: Permission): { resource: string; action: string } {
  const separator = permission.indexOf('.');
  return {
    resource: permission.slice(0, separator),
    action: permission.slice(separator + 1),
  };
}

/**
 * Permissions whose use is individually notable in the audit log.
 *
 * Everything is audited; these additionally warrant review by a supervisor,
 * because each one either exposes personal data, moves money, or contradicts an
 * automated control. Listing them here means the audit interceptor does not have
 * to re-derive "was that sensitive?" from the action string.
 */
export const HIGH_RISK_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.CUSTOMER_READ_SENSITIVE,
  PERMISSIONS.KYC_OVERRIDE,
  PERMISSIONS.CREDIT_OVERRIDE,
  PERMISSIONS.APPROVAL_WAIVE_CONDITION,
  PERMISSIONS.DISBURSEMENT_RELEASE,
  PERMISSIONS.PAYMENT_REVERSE,
  PERMISSIONS.PENALTY_WAIVE,
  PERMISSIONS.LOAN_RESTRUCTURE,
  PERMISSIONS.POLICY_UPDATE,
  PERMISSIONS.ROLE_MANAGE,
  // The moment an access change stops being a proposal and becomes the
  // platform's configuration. If any single act in administration warrants a
  // supervisor reading it afterwards, it is this one.
  PERMISSIONS.ADMIN_CHANGE_APPROVE,
];

export function isHighRisk(permission: Permission): boolean {
  return HIGH_RISK_PERMISSIONS.includes(permission);
}

// -----------------------------------------------------------------------------
// Roles
// -----------------------------------------------------------------------------

export const ROLES = {
  ADMIN: 'ADMIN',
  BRANCH_MANAGER: 'BRANCH_MANAGER',
  LOAN_OFFICER: 'LOAN_OFFICER',
  CREDIT_ANALYST: 'CREDIT_ANALYST',
  CREDIT_MANAGER: 'CREDIT_MANAGER',
  CREDIT_COMMITTEE: 'CREDIT_COMMITTEE',
  RISK_OFFICER: 'RISK_OFFICER',
  COMPLIANCE_OFFICER: 'COMPLIANCE_OFFICER',
  COLLECTIONS_OFFICER: 'COLLECTIONS_OFFICER',
  FINANCE_OFFICER: 'FINANCE_OFFICER',
  AUDITOR: 'AUDITOR',
} as const;

export type RoleCode = (typeof ROLES)[keyof typeof ROLES];

export interface RoleDefinition {
  code: RoleCode;
  name: string;
  description: string;
  permissions: readonly Permission[];
  /** System roles cannot be edited or deleted through the admin portal. */
  isSystem: boolean;
}

const P = PERMISSIONS;

/**
 * Default role definitions, seeded into the database.
 *
 * The separations encoded here are deliberate and are the point of the whole
 * model:
 *
 * - A **Loan Officer** originates but cannot decide or approve. Origination and
 *   credit judgement are different jobs.
 * - A **Credit Analyst** assesses, decides, and holds the smallest approval
 *   tier — but the ABAC rule refuses anyone the file they themselves assessed,
 *   so one person can never take a file from assessment to approval.
 * - A **Credit Manager** approves but cannot assess. Same control, role-shaped.
 * - A **Finance Officer** releases funds but has no say in the credit decision,
 *   so no single person can both approve a loan and pay it out.
 * - An **Auditor** reads everything and changes nothing.
 * - An **Admin** configures the platform but holds no credit authority at all —
 *   the ability to grant permissions must not come bundled with the ability to
 *   approve lending, or the control is circular.
 */
export const ROLE_DEFINITIONS: readonly RoleDefinition[] = [
  {
    code: ROLES.ADMIN,
    name: 'System Administrator',
    description:
      'Configures products, policies, users and roles. Deliberately holds no credit or disbursement authority.',
    isSystem: true,
    permissions: [
      P.PRODUCT_READ, P.PRODUCT_CREATE, P.PRODUCT_UPDATE,
      P.POLICY_READ, P.POLICY_UPDATE,
      P.APPROVAL_MATRIX_MANAGE,
      P.USER_READ, P.USER_MANAGE, P.ROLE_MANAGE, P.BRANCH_MANAGE,
      P.NOTIFICATION_TEMPLATE_MANAGE,
      P.AUDIT_READ, P.REPORT_READ,
    ],
  },
  {
    code: ROLES.BRANCH_MANAGER,
    name: 'Branch Manager',
    description: 'Oversees origination within a branch and assigns work.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ, P.CUSTOMER_CREATE, P.CUSTOMER_UPDATE,
      P.APPLICATION_READ, P.APPLICATION_CREATE, P.APPLICATION_UPDATE,
      P.APPLICATION_ASSIGN, P.APPLICATION_CANCEL,
      P.DOCUMENT_READ, P.DOCUMENT_UPLOAD, P.DOCUMENT_DOWNLOAD,
      P.KYC_READ, P.CREDIT_READ, P.APPROVAL_READ, P.COLLATERAL_READ,
      P.LOAN_READ, P.PAYMENT_READ, P.COLLECTION_READ,
      // Supervisory, and deliberately not held by the collections officer:
      // assigning the work and forgiving the charge are both decisions about
      // someone else's case load and someone else's debt.
      P.COLLECTION_ASSIGN, P.PENALTY_WAIVE,
      P.REPORT_READ,
    ],
  },
  {
    code: ROLES.LOAN_OFFICER,
    name: 'Loan Officer',
    description: 'Originates applications and gathers documents. Cannot decide or approve.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ, P.CUSTOMER_CREATE, P.CUSTOMER_UPDATE,
      P.APPLICATION_READ, P.APPLICATION_CREATE, P.APPLICATION_UPDATE, P.APPLICATION_SUBMIT,
      P.DOCUMENT_READ, P.DOCUMENT_UPLOAD, P.DOCUMENT_DOWNLOAD,
      P.KYC_READ,
      P.COLLATERAL_READ, P.COLLATERAL_UPDATE,
      P.PRODUCT_READ,
    ],
  },
  {
    code: ROLES.CREDIT_ANALYST,
    name: 'Credit Analyst',
    // Analysts hold approval authority for the smallest tier (the approval
    // matrix caps them at 500,000). The segregation-of-duties control is not
    // "analysts never approve" — it is that *no one approves a file they
    // assessed*, which the ABAC maker-checker rule enforces per application.
    // The earlier shape (no approval.act at all) contradicted the seeded
    // matrix, whose tier 1 names CREDIT_ANALYST as the approving role: tier-1
    // files would have been approvable by nobody the matrix intended.
    description:
      'Assesses affordability and approves within the smallest authority tier. Never approves a file they assessed.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ, P.CUSTOMER_READ_SENSITIVE,
      P.APPLICATION_READ, P.APPLICATION_UPDATE,
      P.DOCUMENT_READ, P.DOCUMENT_VERIFY, P.DOCUMENT_REJECT, P.DOCUMENT_DOWNLOAD,
      P.KYC_READ,
      P.CREDIT_READ, P.CREDIT_ASSESS, P.CREDIT_DECIDE, P.CREDIT_BUREAU_INQUIRE,
      P.APPROVAL_READ, P.APPROVAL_ACT,
      P.COLLATERAL_READ, P.COLLATERAL_VALUE, P.COLLATERAL_VERIFY_TITLE,
      P.PRODUCT_READ, P.REPORT_READ,
    ],
  },
  {
    code: ROLES.CREDIT_MANAGER,
    name: 'Credit Manager',
    description: 'Approves within delegated authority. Cannot perform the assessment being approved.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ, P.CUSTOMER_READ_SENSITIVE,
      P.APPLICATION_READ, P.APPLICATION_READ_ALL_BRANCHES, P.APPLICATION_ASSIGN,
      P.DOCUMENT_READ, P.DOCUMENT_DOWNLOAD,
      P.KYC_READ,
      P.CREDIT_READ, P.CREDIT_OVERRIDE,
      P.APPROVAL_READ, P.APPROVAL_ACT, P.APPROVAL_DELEGATE, P.APPROVAL_WAIVE_CONDITION,
      P.COLLATERAL_READ,
      P.LOAN_READ, P.LOAN_RESTRUCTURE,
      P.PRODUCT_READ, P.REPORT_READ,
    ],
  },
  {
    code: ROLES.CREDIT_COMMITTEE,
    name: 'Credit Committee',
    description: 'Approves the largest and most complex exposures.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ, P.CUSTOMER_READ_SENSITIVE,
      P.APPLICATION_READ, P.APPLICATION_READ_ALL_BRANCHES,
      P.DOCUMENT_READ, P.DOCUMENT_DOWNLOAD,
      P.KYC_READ, P.CREDIT_READ, P.CREDIT_OVERRIDE,
      P.APPROVAL_READ, P.APPROVAL_ACT, P.APPROVAL_WAIVE_CONDITION,
      P.COLLATERAL_READ, P.LOAN_READ,
      P.PRODUCT_READ, P.REPORT_READ, P.AUDIT_READ,
    ],
  },
  {
    code: ROLES.RISK_OFFICER,
    name: 'Risk Officer',
    description: 'Monitors portfolio risk and reviews policy performance.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ,
      P.APPLICATION_READ, P.APPLICATION_READ_ALL_BRANCHES,
      P.CREDIT_READ, P.APPROVAL_READ, P.COLLATERAL_READ,
      P.LOAN_READ, P.PAYMENT_READ, P.COLLECTION_READ,
      P.POLICY_READ, P.POLICY_APPROVE, P.PRODUCT_READ,
      // Publishing a product version is the checker half of product
      // configuration: the administrator drafts pricing and eligibility, and
      // someone accountable for risk puts it into force. Without this grant the
      // permission existed but belonged to nobody, so a drafted version could
      // never be published — configuration that cannot be completed.
      P.PRODUCT_APPROVE,
      // The checker half of administration, for the same reason: the
      // administrator proposes a change to staff, roles, branches, authority or
      // templates, and somebody accountable for risk puts it into effect.
      // Without a holder outside the ADMIN role this permission would belong to
      // nobody, and every administrative change would sit pending forever.
      P.ADMIN_CHANGE_APPROVE,
      P.AUDIT_READ, P.REPORT_READ, P.REPORT_EXPORT,
    ],
  },
  {
    code: ROLES.COMPLIANCE_OFFICER,
    name: 'Compliance Officer',
    description: 'Reviews customer due diligence and sanctions screening outcomes.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ, P.CUSTOMER_READ_SENSITIVE, P.CUSTOMER_SUSPEND,
      P.APPLICATION_READ, P.APPLICATION_READ_ALL_BRANCHES,
      P.KYC_READ, P.KYC_REVIEW, P.KYC_APPROVE, P.KYC_REJECT, P.KYC_OVERRIDE,
      P.DOCUMENT_READ, P.DOCUMENT_VERIFY, P.DOCUMENT_REJECT, P.DOCUMENT_DOWNLOAD,
      // A second holder alongside the Risk Officer, and not for redundancy's
      // sake: who holds which access is compliance's subject matter. It also
      // means one person being on leave does not stop the platform being
      // administered, which is the practical failure mode of a control that
      // exactly one person can satisfy.
      P.ADMIN_CHANGE_APPROVE,
      P.AUDIT_READ, P.REPORT_READ, P.REPORT_EXPORT,
    ],
  },
  {
    code: ROLES.COLLECTIONS_OFFICER,
    name: 'Collections Officer',
    description: 'Works delinquent accounts and records collection activity.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ,
      P.LOAN_READ, P.PAYMENT_READ,
      P.COLLECTION_READ, P.COLLECTION_ACT,
      P.REPORT_READ,
    ],
  },
  {
    code: ROLES.FINANCE_OFFICER,
    name: 'Finance Officer',
    description:
      'Releases approved funds and posts payments. Holds no credit authority, so approval and payout stay separate.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ,
      P.APPLICATION_READ,
      P.DISBURSEMENT_READ, P.DISBURSEMENT_PREPARE, P.DISBURSEMENT_RELEASE,
      P.LOAN_READ,
      P.PAYMENT_READ, P.PAYMENT_POST, P.PAYMENT_REVERSE,
      P.REPORT_READ, P.REPORT_EXPORT,
    ],
  },
  {
    code: ROLES.AUDITOR,
    name: 'Internal Auditor',
    description: 'Reads everything, changes nothing.',
    isSystem: true,
    permissions: [
      P.CUSTOMER_READ,
      P.APPLICATION_READ, P.APPLICATION_READ_ALL_BRANCHES,
      P.DOCUMENT_READ,
      P.KYC_READ, P.CREDIT_READ, P.APPROVAL_READ, P.COLLATERAL_READ,
      P.DISBURSEMENT_READ, P.LOAN_READ, P.PAYMENT_READ, P.COLLECTION_READ,
      P.PRODUCT_READ, P.POLICY_READ, P.USER_READ,
      P.AUDIT_READ, P.REPORT_READ, P.REPORT_EXPORT,
    ],
  },
];

export function getRoleDefinition(code: RoleCode): RoleDefinition | undefined {
  return ROLE_DEFINITIONS.find((role) => role.code === code);
}
