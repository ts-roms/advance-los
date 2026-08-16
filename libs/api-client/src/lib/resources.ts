import type {
  AdminChangeEntity,
  AdminChangeOperation,
  AdminChangeStatus,
  ApplicationStatus,
  LoanProductCategory,
  NotificationChannel,
  StaffStatus,
} from '@los/shared';

/**
 * Response shapes for the endpoints the portals use.
 *
 * Hand-written rather than generated from OpenAPI for now. When the surface
 * grows past a handful of endpoints this should be generated from the published
 * spec instead — a hand-maintained copy of a contract eventually disagrees with
 * it, and the disagreement shows up as a runtime shape error rather than a
 * compile error.
 *
 * Note every monetary field is `string`. That is the contract, not an oversight:
 * a JSON number would be parsed as a double before any code here could stop it.
 */

export interface ProductSummaryResponse {
  id: string;
  code: string;
  name: string;
  category: LoanProductCategory;
  description: string | null;
  sortOrder: number;
}

export interface ProductTermsResponse {
  versionId: string;
  versionNumber: number;
  product: ProductSummaryResponse;
  currency: string;
  amount: { min: string; max: string; step: string | null };
  term: { minMonths: number; maxMonths: number; allowedMonths: number[] };
  pricing: { interestMethod: string; repaymentFrequency: string; baseAnnualRate: string };
  thresholds: {
    minAge: number;
    maxAgeAtMaturity: number;
    minMonthlyGrossIncome: string;
    maxDebtToIncomeRatio: string;
    maxLoanToValueRatio: string | null;
    minCreditScore: number | null;
  };
  structure: {
    requiresCollateral: boolean;
    requiresGuarantor: boolean;
    allowsCoBorrower: boolean;
    maxCoBorrowers: number;
    allowsTrancheDisbursement: boolean;
    disburseToDealer: boolean;
  };
  fees: {
    type: string;
    name: string;
    calculation: string;
    timing: string;
    amount: string | null;
    rate: string | null;
  }[];
  documentRequirements: {
    id: string;
    documentType: string;
    name: string;
    description: string | null;
    isMandatory: boolean;
    minCount: number;
  }[];
}

export interface ScheduleRowResponse {
  periodNumber: number;
  dueDate: string;
  openingBalance: string;
  instalment: string;
  principal: string;
  interest: string;
  closingBalance: string;
}

export interface QuoteResponse {
  productCode: string;
  productVersionId: string;
  currency: string;
  amount: string;
  termMonths: number;
  annualRate: string;
  effectiveAnnualRate: string;
  interestMethod: string;
  instalment: string;
  finalInstalment: string;
  totalInterest: string;
  totalFees: string;
  totalRepayable: string;
  netProceeds: string;
  firstDueDate: string;
  fees: { type: string; name: string; timing: string; amount: string }[];
  schedule: ScheduleRowResponse[];
}

export interface WizardStepResponse {
  id: string;
  label: string;
  description: string;
  sections: { id: string; label: string; isRequired: boolean; reason?: string }[];
}

export interface ApplicationResponse {
  id: string;
  applicationNumber: string;
  status: ApplicationStatus;
  editable: boolean;
  product: { code: string; name: string; category: string };
  productVersionId: string;
  requestedAmount: string;
  requestedTermMonths: number;
  currency: string;
  purpose: string | null;
  completedSteps: string[];
  currentStep: string | null;
  createdAt: string;
  submittedAt: string | null;
  steps: { id: string; label: string; state: string; navigable: boolean }[];
  readiness: {
    ready: boolean;
    issues: { code: string; message: string; stepId?: string; subject?: string }[];
  };

  // --- Staff detail ---------------------------------------------------------
  // Absent from the customer portal's use of this endpoint, hence optional.
  applicant?: {
    id: string;
    customerNumber: string;
    fullName: string;
    email: string;
    mobileNumber: string;
    kycStatus: string;
  } | null;
  approvedAmount?: string | null;
  approvedTermMonths?: number | null;
  offerExpiresAt?: string | null;
  assignedToName?: string | null;
  contract?: { id: string; contractNumber: string; status: string } | null;
  loanAccount?: { id: string; loanNumber: string; status: string } | null;
  history?: {
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    actorName: string | null;
    at: string;
  }[];
}

export interface RecordedCreditResponse {
  assessments: {
    id: string;
    sequenceNumber: number;
    currency: string;
    grossMonthlyIncome: string;
    recognisedMonthlyIncome: string;
    netMonthlyIncome: string;
    existingMonthlyObligations: string;
    proposedInstalment: string;
    totalMonthlyObligations: string;
    disposableIncome: string;
    debtToIncomeRatio: string;
    loanToValueRatio: string | null;
    affordableInstalment: string | null;
    internalScore: number | null;
    bureauScore: number | null;
    riskGrade: string | null;
    engineVersion: string;
    calculatedAt: string;
    /**
     * The model's contribution, as recorded at the time.
     *
     * Null when no scorer ran. Never recomputed for display — a retrained model
     * would otherwise restate history (ADR-0006).
     */
    model: {
      name: string;
      version: string | null;
      /** Modelled probability of default, `0`–`1`, as a decimal string. */
      score: string | null;
      explanation: {
        recommendation?: string;
        baseline?: string;
        attributions?: {
          feature: string;
          value: string | number | null;
          contribution: string;
          direction: string;
        }[];
        inputHash?: string;
        /** False means the coefficients were never fitted against outcomes. */
        calibrated?: boolean;
      } | null;
    } | null;
  }[];
  decisions: {
    id: string;
    outcome: string;
    source: string;
    reasonCode: string | null;
    reasonText: string | null;
    engineVersion: string;
    rules: { code: string; effect: string; passed: boolean; failureMessage?: string | null }[];
    decidedAt: string;
    decidedByStaffId: string | null;
    decidedBySystem: string | null;
    productVersionId: string | null;
  }[];
}

export interface PendingApprovalResponse {
  id: string;
  stepNumber: number;
  requiredRoleCode: string;
  matrixCode: string;
  requiredApprovals: number;
  receivedApprovals: number;
  amount: string;
  currency: string;
  dueAt: string | null;
  actions: { type: string; actorRoleCode: string; actedAt: string }[];
}

export interface AdminProductResponse {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string | null;
  isActive: boolean;
  versions: {
    id: string;
    versionNumber: number;
    status: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    isInForce: boolean;
    baseAnnualRate: string;
    minAmount: string;
    maxAmount: string;
    changeReason: string | null;
    approvedAt: string | null;
  }[];
}

export interface ProductVersionResponse {
  id: string;
  versionNumber: number;
  status: string;
  editable: boolean;
  product: { id: string; code: string; name: string; category: string };
  effectiveFrom: string;
  effectiveTo: string | null;
  currency: string;
  amount: { min: string; max: string; step: string };
  term: { minMonths: number; maxMonths: number; allowedMonths: number[] };
  pricing: {
    interestMethod: string;
    repaymentFrequency: string;
    dayCountConvention: string;
    baseAnnualRate: string;
  };
  thresholds: {
    minAge: number;
    maxAgeAtMaturity: number;
    minMonthlyGrossIncome: string;
    minEmploymentMonths: number;
    maxDebtToIncomeRatio: string;
    maxLoanToValueRatio: string | null;
    minCreditScore: number | null;
  };
  structure: {
    requiresCollateral: boolean;
    requiresGuarantor: boolean;
    allowsCoBorrower: boolean;
    maxCoBorrowers: number;
    allowsTrancheDisbursement: boolean;
    disburseToDealer: boolean;
  };
  repayment: {
    firstPaymentOffsetDays: number;
    gracePeriodDays: number;
    allowsEarlySettlement: boolean;
    latePenaltyRate: string | null;
    latePenaltyGraceDays: number;
  };
  fees: { id: string; type: string; name: string; calculation: string; timing: string; amount: string | null; rate: string | null }[];
  documentRequirements: { id: string; documentType: string; name: string; isMandatory: boolean; minCount: number }[];
  eligibilityRules: { code: string; name: string; effect: string; failureMessage: string; priority: number; expression: unknown }[];
  changeReason: string | null;
  createdByStaffId: string | null;
  approvedByStaffId: string | null;
  approvedAt: string | null;
}

export interface CollectionCaseRow {
  id: string;
  caseNumber: string;
  status: string;
  loanId: string;
  loanNumber: string;
  borrowerName: string;
  mobileNumber: string;
  daysPastDue: number;
  currency: string;
  amountOverdue: string;
  assignedToStaffId: string | null;
  promisedAmount: string | null;
  promisedDate: string | null;
  promiseBroken: boolean;
  lastActivity: { type: string; outcome: string; at: string } | null;
  openedAt: string;
}

export interface CollectionCaseDetail extends Omit<CollectionCaseRow, 'promiseBroken' | 'lastActivity' | 'amountOverdue'> {
  email: string;
  amountOverdueAtOpen: string;
  penaltyBalance: string;
  closedAt: string | null;
  closedReason: string | null;
  activities: {
    id: string;
    type: string;
    outcome: string;
    note: string | null;
    promisedAmount: string | null;
    promisedDate: string | null;
    contactedPerson: string | null;
    performedByStaffId: string | null;
    occurredAt: string;
  }[];
}

export interface PortalSessionResponse {
  authenticated: boolean;
  customer?: {
    customerId: string;
    customerNumber: string;
    displayName: string;
    email: string;
    kycStatus: string;
  };
}

export interface PortalApplicationResponse {
  id: string;
  applicationNumber: string;
  status: ApplicationStatus;
  productName: string;
  requestedAmount: string;
  requestedTermMonths: number;
  approvedAmount: string | null;
  approvedTermMonths?: number | null;
  currency: string;
  purpose?: string | null;
  submittedAt: string | null;
  createdAt?: string;
  offerExpiresAt: string | null;
  canAcceptOffer: boolean;
  contract?: {
    contractNumber: string;
    status: string;
    instalment: string;
    totalRepayable: string;
  } | null;
  loanId?: string | null;
  documents?: { id: string; type: string; fileName: string; status: string; uploadedAt: string }[];
  timeline?: { status: string; at: string }[];
}

export interface PortalLoanResponse {
  id: string;
  loanNumber: string;
  status: string;
  principal: string;
  instalment: string;
  currency: string;
  outstanding: string;
  totalPaid?: string;
  daysPastDue: number;
  maturityDate: string | null;
  nextDue?: { periodNumber: number; dueDate: string; amount: string } | null;
  schedule?: {
    periodNumber: number;
    dueDate: string;
    instalment: string;
    principal: string;
    interest: string;
    isSettled: boolean;
  }[];
  payments?: { receiptNumber: string; receivedAt: string; method: string; amount: string }[];
}

export interface PageResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface QueueRowResponse {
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
  createdAt: string;
  submittedAt: string | null;
}

export interface QueueFilters {
  status?: string;
  productCode?: string;
  assignment?: string;
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: 'oldest' | 'newest';
}

export interface LoanSummaryResponse {
  id: string;
  loanNumber: string;
  status: string;
  borrowerName: string;
  principal: string;
  principalBalance: string;
  instalment: string;
  currency: string;
  daysPastDue: number;
  maturityDate: string | null;
}

export interface LedgerRowResponse {
  sequenceNumber: number;
  type: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: string;
  balanceAfter: string;
  effectiveDate: string;
  description: string | null;
}

export interface LoanAccountResponse {
  id: string;
  loanNumber: string;
  status: string;
  principal: string;
  instalment: string;
  termMonths: number;
  currency: string;
  principalBalance: string;
  firstDueDate: string | null;
  maturityDate: string | null;
  schedule: {
    periodNumber: number;
    dueDate: string;
    instalment: string;
    principal: string;
    interest: string;
    closingBalance: string;
    isSettled: boolean;
  }[];
  ledger: LedgerRowResponse[];
}

export interface ContractResponse {
  id: string;
  contractNumber: string;
  status: string;
  principal: string;
  annualRate: string;
  effectiveAnnualRate: string;
  termMonths: number;
  instalment: string;
  totalRepayable: string;
  currency: string;
  expiresAt: string | null;
}

export interface DisbursementResponse {
  id: string;
  status: string;
  grossAmount: string;
  deductions: string;
  netAmount: string;
  currency: string;
  providerReference: string | null;
  failureReason: string | null;
  replayed: boolean;
}

export interface PaymentResponse {
  id: string;
  receiptNumber: string;
  status: string;
  method: string;
  amount: string;
  appliedAmount: string;
  unappliedAmount: string;
  currency: string;
  receivedAt: string;
  externalReference: string | null;
  replayed: boolean;
  reversed?: boolean;
  allocations?: { periodNumber: number | null; type: string; amount: string }[];
  balances?: {
    principal: string;
    interest: string;
    fees: string;
    penalties: string;
    totalOutstanding: string;
  };
  loanStatus?: string;
}

export interface CustomerResponse {
  id: string;
  customerNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  mobileNumber: string;
  dateOfBirth: string;
  civilStatus: string;
  status: string;
  kycStatus: string;
}

export interface SessionResponse {
  authenticated: boolean;
  staffId?: string;
  roles?: string[];
  permissions?: string[];
  branchId?: string | null;
}

// --- Administration ---------------------------------------------------------
//
// The directory reads and the change-control lifecycle. Note that every
// configuration write returns an `AdminChangeDetail`, never the changed record:
// nothing is written until a second person approves it, and a response shaped
// like the updated entity would imply otherwise.

export interface StaffRowResponse {
  id: string;
  employeeNo: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  status: StaffStatus;
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
  roleCodes: string[];
  roleNames: string[];
}

export interface StaffDetailResponse extends StaffRowResponse {
  /** What the roles held add up to, so authority is visible before it is granted. */
  effectivePermissions: string[];
  mfaEnrolled: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  /** Whether a local password exists. Never the hash. */
  hasLocalPassword: boolean;
  createdAt: string;
}

export interface RoleRowResponse {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  assignedCount: number;
  /** Whether the grants still match the seeded defaults. */
  divergedFromDefault: boolean;
  /** Segregation-of-duties conflicts this grant set creates. */
  warnings: string[];
}

export interface PermissionCatalogueResponse {
  groups: {
    resource: string;
    permissions: { code: string; action: string; highRisk: boolean; seeded: boolean }[];
  }[];
}

export interface BranchRowResponse {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  parentBranchId: string | null;
  parentBranchName: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  countryCode: string;
  staffCount: number;
  applicationCount: number;
}

export interface AuthorityRowResponse {
  id: string;
  code: string;
  name: string;
  productId: string | null;
  productName: string | null;
  branchId: string | null;
  branchName: string | null;
  riskGrade: string | null;
  minAmount: string;
  maxAmount: string | null;
  currency: string;
  requiredRoleCode: string;
  stepNumber: number;
  requiredApprovals: number;
  allowsSelfApproval: boolean;
  escalationHours: number | null;
  escalationRoleCode: string | null;
  isActive: boolean;
}

export interface TemplateRowResponse {
  id: string;
  code: string;
  channel: NotificationChannel;
  locale: string;
  subject: string | null;
  body: string;
  variables: string[];
  isActive: boolean;
  version: number;
  updatedAt: string;
  /** Superseded versions, kept because a notification records the one it used. */
  history: {
    id: string;
    version: number;
    subject: string | null;
    body: string;
    updatedAt: string;
  }[];
}

export interface AdminLookupsResponse {
  branches: { id: string; code: string; name: string }[];
  roles: { id: string; code: string; name: string; isSystem: boolean }[];
  products: { id: string; code: string; name: string }[];
}

export interface AdminChangeRowResponse {
  id: string;
  reference: string;
  entity: AdminChangeEntity;
  operation: AdminChangeOperation;
  targetId: string | null;
  targetLabel: string;
  status: AdminChangeStatus;
  changeReason: string;
  requestedByStaffId: string;
  requestedByName: string | null;
  requestedAt: string;
  submittedAt: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
}

export interface AdminChangeDetailResponse extends AdminChangeRowResponse {
  proposed: Record<string, unknown>;
  baseline: Record<string, unknown> | null;
  /** The diff an approver reads. */
  changes: { field: string; from: unknown; to: unknown }[];
  /**
   * Administered fields that moved under this request since it was raised.
   * Non-empty means approving it would silently revert whatever changed.
   */
  drifted: string[];
  /** Segregation-of-duties concerns, for a role change. */
  warnings: string[];
  decidedByStaffId: string | null;
  decisionNote: string | null;
  appliedAt: string | null;
}

export interface AuditRowResponse {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  actorType: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  channel: string | null;
  ipAddress: string | null;
  reason: string | null;
  changedFields: string[];
  beforeState: unknown;
  afterState: unknown;
  correlationId: string | null;
  occurredAt: string;
}

export interface AuditFilters {
  entityType?: string;
  entityId?: string;
  actorId?: string;
  action?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface SignInResponse {
  displayName: string;
  expiresAt: string;
  roles: string[];
  permissions: string[];
  branchId: string | null;
  token: string;
}
