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
