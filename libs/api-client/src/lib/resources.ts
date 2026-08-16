import type { ApplicationStatus, LoanProductCategory } from '@los/shared';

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

export interface SignInResponse {
  displayName: string;
  expiresAt: string;
  roles: string[];
  permissions: string[];
  branchId: string | null;
  token: string;
}
