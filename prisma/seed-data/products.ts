/**
 * The five launch products, as configuration.
 *
 * This file is the clearest demonstration that the platform is configuration-
 * driven rather than five applications sharing a database. Everything that makes
 * a housing loan different from a motorcycle loan — the amounts, the tenures,
 * the interest method, the fees, the documents, the eligibility rules, whether
 * collateral is required at all — is data here, and there is no branch anywhere
 * in the codebase on "is this a housing loan".
 *
 * Adding a sixth product is an INSERT.
 */

import type { Expression } from '../../libs/rules/src/index';

export interface SeedFee {
  key: string;
  type: string;
  name: string;
  calculation: string;
  timing: string;
  amount?: string;
  rate?: string;
  minAmount?: string;
  maxAmount?: string;
  isOptional?: boolean;
  sortOrder: number;
}

export interface SeedDocumentRequirement {
  key: string;
  documentType: string;
  name: string;
  description?: string;
  isMandatory: boolean;
  appliesToPartyRole?: string;
  conditionExpression?: Expression;
  maxAgeDays?: number;
  minCount?: number;
  sortOrder: number;
}

export interface SeedEligibilityRule {
  code: string;
  name: string;
  description?: string;
  expression: Expression;
  effect: 'BLOCK_SUBMISSION' | 'DECLINE' | 'REFER' | 'CONDITION' | 'WARN';
  failureMessage: string;
  priority: number;
}

export interface SeedProduct {
  code: string;
  name: string;
  category: 'PERSONAL' | 'SALARY' | 'HOUSING' | 'AUTO' | 'MOTORCYCLE';
  description: string;
  sortOrder: number;
  version: {
    currency: string;
    minAmount: string;
    maxAmount: string;
    amountStep: string;
    minTermMonths: number;
    maxTermMonths: number;
    allowedTermMonths: number[];
    interestMethod: 'REDUCING_BALANCE' | 'FLAT' | 'DISCOUNTED' | 'SIMPLE_ACTUAL_365';
    repaymentFrequency: 'WEEKLY' | 'BIWEEKLY' | 'SEMI_MONTHLY' | 'MONTHLY' | 'QUARTERLY';
    baseAnnualRate: string;
    minAnnualRate?: string;
    maxAnnualRate?: string;
    riskPricingAdjustments: Record<string, number>;
    minAge: number;
    maxAgeAtMaturity: number;
    minMonthlyGrossIncome: string;
    minEmploymentMonths: number;
    minBusinessYears?: number;
    maxDebtToIncomeRatio: string;
    maxLoanToValueRatio?: string;
    minCreditScore?: number;
    requiresCollateral: boolean;
    requiresGuarantor: boolean;
    allowsCoBorrower: boolean;
    maxCoBorrowers: number;
    allowsTrancheDisbursement: boolean;
    disburseToDealer: boolean;
    firstPaymentOffsetDays: number;
    gracePeriodDays: number;
    latePenaltyRate?: string;
    latePenaltyGraceDays: number;
    prepaymentPenaltyRate?: string;
    changeReason: string;
  };
  fees: SeedFee[];
  documents: SeedDocumentRequirement[];
  rules: SeedEligibilityRule[];
}

/** Applicant must be employed. Reused across the employment-based products. */
const EMPLOYED: Expression = {
  op: 'in',
  left: { fact: 'employmentType' },
  right: { value: ['REGULAR', 'PROBATIONARY', 'CONTRACTUAL', 'PROJECT_BASED', 'OVERSEAS_WORKER'] },
};

const SELF_EMPLOYED: Expression = {
  op: 'in',
  left: { fact: 'employmentType' },
  right: { value: ['SELF_EMPLOYED', 'BUSINESS_OWNER', 'FREELANCE'] },
};

export const SEED_PRODUCTS: SeedProduct[] = [
  // ---------------------------------------------------------------------------
  // Personal loan — unsecured, the simplest configuration.
  // ---------------------------------------------------------------------------
  {
    code: 'PL-STD',
    name: 'Personal Loan',
    category: 'PERSONAL',
    description: 'Unsecured financing for personal expenses, education or debt consolidation.',
    sortOrder: 1,
    version: {
      currency: 'PHP',
      minAmount: '20000.0000',
      maxAmount: '1000000.0000',
      amountStep: '1000.0000',
      minTermMonths: 6,
      maxTermMonths: 36,
      allowedTermMonths: [6, 12, 18, 24, 36],
      interestMethod: 'REDUCING_BALANCE',
      repaymentFrequency: 'MONTHLY',
      baseAnnualRate: '0.240000',
      minAnnualRate: '0.180000',
      maxAnnualRate: '0.360000',
      riskPricingAdjustments: { A: 0, B: 0.02, C: 0.05, D: 0.09, E: 0.12 },
      minAge: 21,
      maxAgeAtMaturity: 65,
      minMonthlyGrossIncome: '18000.0000',
      minEmploymentMonths: 12,
      maxDebtToIncomeRatio: '0.400000',
      minCreditScore: 600,
      requiresCollateral: false,
      requiresGuarantor: false,
      allowsCoBorrower: true,
      maxCoBorrowers: 1,
      allowsTrancheDisbursement: false,
      disburseToDealer: false,
      firstPaymentOffsetDays: 30,
      gracePeriodDays: 3,
      latePenaltyRate: '0.030000',
      latePenaltyGraceDays: 3,
      prepaymentPenaltyRate: '0.030000',
      changeReason: 'Initial product configuration.',
    },
    fees: [
      {
        key: 'processing',
        type: 'PROCESSING',
        name: 'Processing fee',
        calculation: 'PERCENTAGE_OF_PRINCIPAL',
        timing: 'DEDUCTED_FROM_PROCEEDS',
        rate: '0.030000',
        minAmount: '1000.0000',
        maxAmount: '15000.0000',
        sortOrder: 1,
      },
      {
        key: 'dst',
        type: 'DOCUMENTARY_STAMP',
        name: 'Documentary stamp tax',
        calculation: 'PERCENTAGE_OF_PRINCIPAL',
        timing: 'DEDUCTED_FROM_PROCEEDS',
        rate: '0.001500',
        sortOrder: 2,
      },
      {
        key: 'credit-investigation',
        type: 'CREDIT_INVESTIGATION',
        name: 'Credit investigation fee',
        calculation: 'FIXED',
        timing: 'DEDUCTED_FROM_PROCEEDS',
        amount: '500.0000',
        sortOrder: 3,
      },
      {
        key: 'late',
        type: 'LATE_PAYMENT',
        name: 'Late payment charge',
        calculation: 'PERCENTAGE_OF_INSTALMENT',
        timing: 'ON_EVENT',
        rate: '0.030000',
        minAmount: '200.0000',
        sortOrder: 4,
      },
    ],
    documents: [
      { key: 'gov-id', documentType: 'GOVERNMENT_ID', name: 'Government-issued ID', isMandatory: true, minCount: 1, sortOrder: 1 },
      { key: 'proof-address', documentType: 'PROOF_OF_ADDRESS', name: 'Proof of address', description: 'A utility bill dated within the last three months.', isMandatory: true, maxAgeDays: 90, sortOrder: 2 },
      { key: 'payslip', documentType: 'PAYSLIP', name: 'Latest payslips', description: 'Your three most recent payslips.', isMandatory: true, minCount: 3, maxAgeDays: 120, conditionExpression: EMPLOYED, sortOrder: 3 },
      { key: 'coe', documentType: 'CERTIFICATE_OF_EMPLOYMENT', name: 'Certificate of employment', isMandatory: true, maxAgeDays: 90, conditionExpression: EMPLOYED, sortOrder: 4 },
      { key: 'itr', documentType: 'INCOME_TAX_RETURN', name: 'Income tax return', description: 'Most recent filed return.', isMandatory: true, conditionExpression: SELF_EMPLOYED, sortOrder: 5 },
      { key: 'permit', documentType: 'BUSINESS_PERMIT', name: 'Business permit', isMandatory: true, conditionExpression: SELF_EMPLOYED, sortOrder: 6 },
      { key: 'bank-stmt', documentType: 'BANK_STATEMENT', name: 'Bank statements', description: 'Three months of statements.', isMandatory: true, minCount: 3, maxAgeDays: 120, sortOrder: 7 },
    ],
    rules: [
      { code: 'AGE_MINIMUM', name: 'Minimum age', expression: { op: 'gte', left: { fact: 'applicantAge' }, right: { value: 21 } }, effect: 'BLOCK_SUBMISSION', failureMessage: 'Applicants must be at least 21 years old.', priority: 10 },
      { code: 'AGE_AT_MATURITY', name: 'Age at maturity', expression: { op: 'lte', left: { fact: 'ageAtMaturity' }, right: { value: 65 } }, effect: 'DECLINE', failureMessage: 'The loan must be fully repaid before your 65th birthday.', priority: 20 },
      { code: 'MIN_INCOME', name: 'Minimum income', expression: { op: 'gte', left: { fact: 'recognisedMonthlyIncome' }, right: { value: 18000 } }, effect: 'DECLINE', failureMessage: 'A recognised monthly income of at least PHP 18,000 is required.', priority: 30 },
      { code: 'MAX_DTI', name: 'Debt-to-income limit', expression: { op: 'lte', left: { fact: 'debtToIncomeRatio' }, right: { value: 0.4 } }, effect: 'DECLINE', failureMessage: 'Your total monthly obligations would exceed 40% of your income.', priority: 40 },
      { code: 'MIN_CREDIT_SCORE', name: 'Minimum credit score', expression: { op: 'gte', left: { fact: 'creditScore' }, right: { value: 600 } }, effect: 'REFER', failureMessage: 'Credit score is below the automatic approval threshold.', priority: 50 },
      { code: 'EMPLOYMENT_TENURE', name: 'Employment tenure', expression: { op: 'or', operands: [{ op: 'gte', left: { fact: 'employmentMonths' }, right: { value: 12 } }, { op: 'gte', left: { fact: 'businessYears' }, right: { value: 2 } }] }, effect: 'REFER', failureMessage: 'At least 12 months of employment, or 2 years in business, is expected.', priority: 60 },
      { code: 'FRAUD_RISK', name: 'Fraud screening', expression: { op: 'ne', left: { fact: 'fraudRisk' }, right: { value: 'HIGH' } }, effect: 'REFER', failureMessage: 'This application requires manual fraud review.', priority: 5 },
    ],
  },

  // ---------------------------------------------------------------------------
  // Salary loan — payroll-deducted, so a higher DTI is tolerable.
  // ---------------------------------------------------------------------------
  {
    code: 'SL-STD',
    name: 'Salary Loan',
    category: 'SALARY',
    description: 'For employed borrowers, repaid by salary deduction.',
    sortOrder: 2,
    version: {
      currency: 'PHP',
      minAmount: '10000.0000',
      maxAmount: '500000.0000',
      amountStep: '1000.0000',
      minTermMonths: 3,
      maxTermMonths: 24,
      allowedTermMonths: [3, 6, 12, 18, 24],
      interestMethod: 'REDUCING_BALANCE',
      repaymentFrequency: 'MONTHLY',
      baseAnnualRate: '0.180000',
      minAnnualRate: '0.140000',
      maxAnnualRate: '0.240000',
      riskPricingAdjustments: { A: 0, B: 0.01, C: 0.03, D: 0.06, E: 0.09 },
      minAge: 21,
      maxAgeAtMaturity: 65,
      minMonthlyGrossIncome: '15000.0000',
      minEmploymentMonths: 6,
      // Higher than the personal loan: repayment is deducted at source before
      // the borrower receives their salary, so collection risk is materially
      // lower. The DTI limit is a risk parameter, not a universal constant —
      // which is exactly why it is configuration.
      maxDebtToIncomeRatio: '0.500000',
      minCreditScore: 550,
      requiresCollateral: false,
      requiresGuarantor: false,
      allowsCoBorrower: false,
      maxCoBorrowers: 0,
      allowsTrancheDisbursement: false,
      disburseToDealer: false,
      firstPaymentOffsetDays: 30,
      gracePeriodDays: 5,
      latePenaltyRate: '0.020000',
      latePenaltyGraceDays: 5,
      changeReason: 'Initial product configuration.',
    },
    fees: [
      { key: 'processing', type: 'PROCESSING', name: 'Processing fee', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.020000', minAmount: '500.0000', maxAmount: '7500.0000', sortOrder: 1 },
      { key: 'dst', type: 'DOCUMENTARY_STAMP', name: 'Documentary stamp tax', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.001500', sortOrder: 2 },
      { key: 'late', type: 'LATE_PAYMENT', name: 'Late payment charge', calculation: 'PERCENTAGE_OF_INSTALMENT', timing: 'ON_EVENT', rate: '0.020000', minAmount: '150.0000', sortOrder: 3 },
    ],
    documents: [
      { key: 'gov-id', documentType: 'GOVERNMENT_ID', name: 'Government-issued ID', isMandatory: true, sortOrder: 1 },
      { key: 'payslip', documentType: 'PAYSLIP', name: 'Latest payslips', isMandatory: true, minCount: 3, maxAgeDays: 90, sortOrder: 2 },
      { key: 'coe', documentType: 'CERTIFICATE_OF_EMPLOYMENT', name: 'Certificate of employment with compensation', isMandatory: true, maxAgeDays: 90, sortOrder: 3 },
      { key: 'debit-authority', documentType: 'AUTO_DEBIT_AUTHORITY', name: 'Salary deduction authority', description: 'Authorises your employer to deduct repayments.', isMandatory: true, sortOrder: 4 },
    ],
    rules: [
      { code: 'MUST_BE_EMPLOYED', name: 'Employment required', expression: EMPLOYED, effect: 'BLOCK_SUBMISSION', failureMessage: 'This product is only available to employed applicants.', priority: 10 },
      { code: 'AGE_MINIMUM', name: 'Minimum age', expression: { op: 'gte', left: { fact: 'applicantAge' }, right: { value: 21 } }, effect: 'BLOCK_SUBMISSION', failureMessage: 'Applicants must be at least 21 years old.', priority: 15 },
      { code: 'MIN_INCOME', name: 'Minimum income', expression: { op: 'gte', left: { fact: 'recognisedMonthlyIncome' }, right: { value: 15000 } }, effect: 'DECLINE', failureMessage: 'A recognised monthly income of at least PHP 15,000 is required.', priority: 30 },
      { code: 'MAX_DTI', name: 'Debt-to-income limit', expression: { op: 'lte', left: { fact: 'debtToIncomeRatio' }, right: { value: 0.5 } }, effect: 'DECLINE', failureMessage: 'Your total monthly obligations would exceed 50% of your income.', priority: 40 },
      { code: 'EMPLOYMENT_TENURE', name: 'Employment tenure', expression: { op: 'gte', left: { fact: 'employmentMonths' }, right: { value: 6 } }, effect: 'REFER', failureMessage: 'At least six months with your current employer is expected.', priority: 50 },
    ],
  },

  // ---------------------------------------------------------------------------
  // Housing loan — secured, long-dated, tranche-capable.
  // ---------------------------------------------------------------------------
  {
    code: 'HL-STD',
    name: 'Housing Loan',
    category: 'HOUSING',
    description: 'Purchase, construct or refinance residential property.',
    sortOrder: 3,
    version: {
      currency: 'PHP',
      minAmount: '500000.0000',
      maxAmount: '20000000.0000',
      amountStep: '10000.0000',
      minTermMonths: 60,
      maxTermMonths: 360,
      allowedTermMonths: [60, 120, 180, 240, 300, 360],
      interestMethod: 'REDUCING_BALANCE',
      repaymentFrequency: 'MONTHLY',
      baseAnnualRate: '0.072500',
      minAnnualRate: '0.060000',
      maxAnnualRate: '0.120000',
      riskPricingAdjustments: { A: 0, B: 0.005, C: 0.015, D: 0.03, E: 0.05 },
      minAge: 21,
      maxAgeAtMaturity: 70,
      minMonthlyGrossIncome: '50000.0000',
      minEmploymentMonths: 24,
      minBusinessYears: 3,
      maxDebtToIncomeRatio: '0.350000',
      maxLoanToValueRatio: '0.800000',
      minCreditScore: 680,
      requiresCollateral: true,
      requiresGuarantor: false,
      allowsCoBorrower: true,
      maxCoBorrowers: 3,
      allowsTrancheDisbursement: true,
      disburseToDealer: false,
      firstPaymentOffsetDays: 30,
      gracePeriodDays: 7,
      latePenaltyRate: '0.010000',
      latePenaltyGraceDays: 7,
      prepaymentPenaltyRate: '0.020000',
      changeReason: 'Initial product configuration.',
    },
    fees: [
      { key: 'processing', type: 'PROCESSING', name: 'Processing fee', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.010000', minAmount: '10000.0000', maxAmount: '100000.0000', sortOrder: 1 },
      { key: 'appraisal', type: 'APPRAISAL', name: 'Property appraisal fee', calculation: 'FIXED', timing: 'PAID_UPFRONT', amount: '5000.0000', sortOrder: 2 },
      { key: 'legal', type: 'NOTARIAL', name: 'Notarial and legal fees', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.002000', sortOrder: 3 },
      { key: 'dst', type: 'DOCUMENTARY_STAMP', name: 'Documentary stamp tax', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.001500', sortOrder: 4 },
      { key: 'registration', type: 'REGISTRATION', name: 'Mortgage registration', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.005000', sortOrder: 5 },
      { key: 'mri', type: 'INSURANCE', name: 'Mortgage redemption insurance', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'AMORTISED', rate: '0.003000', sortOrder: 6 },
      { key: 'fire', type: 'INSURANCE', name: 'Fire and allied perils insurance', calculation: 'PERCENTAGE_OF_COLLATERAL_VALUE', timing: 'AMORTISED', rate: '0.001500', sortOrder: 7 },
    ],
    documents: [
      { key: 'gov-id', documentType: 'GOVERNMENT_ID', name: 'Government-issued ID', isMandatory: true, sortOrder: 1 },
      { key: 'coe', documentType: 'CERTIFICATE_OF_EMPLOYMENT', name: 'Certificate of employment', isMandatory: true, maxAgeDays: 90, conditionExpression: EMPLOYED, sortOrder: 2 },
      { key: 'itr', documentType: 'INCOME_TAX_RETURN', name: 'Income tax return', isMandatory: true, sortOrder: 3 },
      { key: 'bank-stmt', documentType: 'BANK_STATEMENT', name: 'Bank statements', isMandatory: true, minCount: 6, maxAgeDays: 120, sortOrder: 4 },
      { key: 'tct', documentType: 'TRANSFER_CERTIFICATE_OF_TITLE', name: 'Transfer certificate of title', isMandatory: true, sortOrder: 5 },
      { key: 'tax-dec', documentType: 'TAX_DECLARATION', name: 'Tax declaration', isMandatory: true, sortOrder: 6 },
      { key: 'rpt', documentType: 'REAL_PROPERTY_TAX_RECEIPT', name: 'Real property tax receipt', isMandatory: true, maxAgeDays: 365, sortOrder: 7 },
      { key: 'lot-plan', documentType: 'LOT_PLAN', name: 'Lot plan with vicinity map', isMandatory: true, sortOrder: 8 },
      { key: 'appraisal-report', documentType: 'APPRAISAL_REPORT', name: 'Appraisal report', isMandatory: true, sortOrder: 9 },
      { key: 'cts', documentType: 'CONTRACT_TO_SELL', name: 'Contract to sell', isMandatory: false, sortOrder: 10 },
      { key: 'marriage', documentType: 'MARRIAGE_CERTIFICATE', name: 'Marriage certificate', description: 'Required when married, as spousal consent is needed.', isMandatory: true, conditionExpression: { op: 'eq', left: { fact: 'civilStatus' }, right: { value: 'MARRIED' } }, sortOrder: 11 },
      { key: 'coborrower-id', documentType: 'GOVERNMENT_ID', name: 'Co-borrower government ID', isMandatory: true, appliesToPartyRole: 'CO_BORROWER', sortOrder: 12 },
    ],
    rules: [
      { code: 'AGE_AT_MATURITY', name: 'Age at maturity', expression: { op: 'lte', left: { fact: 'ageAtMaturity' }, right: { value: 70 } }, effect: 'DECLINE', failureMessage: 'The loan must be fully repaid before your 70th birthday.', priority: 20 },
      { code: 'MIN_INCOME', name: 'Minimum income', expression: { op: 'gte', left: { fact: 'recognisedMonthlyIncome' }, right: { value: 50000 } }, effect: 'DECLINE', failureMessage: 'A recognised monthly income of at least PHP 50,000 is required.', priority: 30 },
      { code: 'MAX_DTI', name: 'Debt-to-income limit', expression: { op: 'lte', left: { fact: 'debtToIncomeRatio' }, right: { value: 0.35 } }, effect: 'DECLINE', failureMessage: 'Your total monthly obligations would exceed 35% of your income.', priority: 40 },
      { code: 'MAX_LTV', name: 'Loan-to-value limit', expression: { op: 'lte', left: { fact: 'loanToValueRatio' }, right: { value: 0.8 } }, effect: 'DECLINE', failureMessage: 'The loan may not exceed 80% of the appraised property value.', priority: 45 },
      { code: 'MIN_CREDIT_SCORE', name: 'Minimum credit score', expression: { op: 'gte', left: { fact: 'creditScore' }, right: { value: 680 } }, effect: 'REFER', failureMessage: 'Credit score is below the automatic approval threshold for secured lending.', priority: 50 },
      { code: 'TITLE_VERIFIED', name: 'Title verification', expression: { op: 'eq', left: { fact: 'titleVerified' }, right: { value: true } }, effect: 'CONDITION', failureMessage: 'Release of funds is conditional on title verification.', priority: 70 },
    ],
  },

  // ---------------------------------------------------------------------------
  // Auto loan — flat rate, dealer-disbursed, chattel-secured.
  // ---------------------------------------------------------------------------
  {
    code: 'AL-STD',
    name: 'Auto Loan',
    category: 'AUTO',
    description: 'Financing for brand-new and pre-owned vehicles.',
    sortOrder: 4,
    version: {
      currency: 'PHP',
      minAmount: '200000.0000',
      maxAmount: '3000000.0000',
      amountStep: '10000.0000',
      minTermMonths: 12,
      maxTermMonths: 60,
      allowedTermMonths: [12, 24, 36, 48, 60],
      // Vehicle financing is quoted as an add-on (flat) rate in this market.
      interestMethod: 'FLAT',
      repaymentFrequency: 'MONTHLY',
      baseAnnualRate: '0.090000',
      minAnnualRate: '0.070000',
      maxAnnualRate: '0.140000',
      riskPricingAdjustments: { A: 0, B: 0.005, C: 0.015, D: 0.025, E: 0.04 },
      minAge: 21,
      maxAgeAtMaturity: 65,
      minMonthlyGrossIncome: '40000.0000',
      minEmploymentMonths: 12,
      minBusinessYears: 2,
      maxDebtToIncomeRatio: '0.400000',
      maxLoanToValueRatio: '0.800000',
      minCreditScore: 640,
      requiresCollateral: true,
      requiresGuarantor: false,
      allowsCoBorrower: true,
      maxCoBorrowers: 1,
      allowsTrancheDisbursement: false,
      // Funds go to the dealer, not the borrower.
      disburseToDealer: true,
      firstPaymentOffsetDays: 30,
      gracePeriodDays: 5,
      latePenaltyRate: '0.030000',
      latePenaltyGraceDays: 5,
      prepaymentPenaltyRate: '0.050000',
      changeReason: 'Initial product configuration.',
    },
    fees: [
      { key: 'processing', type: 'PROCESSING', name: 'Processing fee', calculation: 'FIXED', timing: 'DEDUCTED_FROM_PROCEEDS', amount: '5000.0000', sortOrder: 1 },
      { key: 'chattel', type: 'CHATTEL_MORTGAGE', name: 'Chattel mortgage registration', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.010000', minAmount: '3000.0000', sortOrder: 2 },
      { key: 'dst', type: 'DOCUMENTARY_STAMP', name: 'Documentary stamp tax', calculation: 'PERCENTAGE_OF_PRINCIPAL', timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.001500', sortOrder: 3 },
      { key: 'insurance', type: 'INSURANCE', name: 'Comprehensive motor insurance', calculation: 'PERCENTAGE_OF_COLLATERAL_VALUE', timing: 'CAPITALISED', rate: '0.025000', sortOrder: 4 },
      { key: 'late', type: 'LATE_PAYMENT', name: 'Late payment charge', calculation: 'PERCENTAGE_OF_INSTALMENT', timing: 'ON_EVENT', rate: '0.030000', minAmount: '500.0000', sortOrder: 5 },
    ],
    documents: [
      { key: 'gov-id', documentType: 'GOVERNMENT_ID', name: 'Government-issued ID', isMandatory: true, sortOrder: 1 },
      { key: 'licence', documentType: 'SECONDARY_ID', name: 'Driver’s licence', isMandatory: true, sortOrder: 2 },
      { key: 'coe', documentType: 'CERTIFICATE_OF_EMPLOYMENT', name: 'Certificate of employment', isMandatory: true, maxAgeDays: 90, conditionExpression: EMPLOYED, sortOrder: 3 },
      { key: 'itr', documentType: 'INCOME_TAX_RETURN', name: 'Income tax return', isMandatory: true, conditionExpression: SELF_EMPLOYED, sortOrder: 4 },
      { key: 'bank-stmt', documentType: 'BANK_STATEMENT', name: 'Bank statements', isMandatory: true, minCount: 3, maxAgeDays: 120, sortOrder: 5 },
      { key: 'quotation', documentType: 'DEALER_QUOTATION', name: 'Dealer quotation', isMandatory: true, maxAgeDays: 30, sortOrder: 6 },
      { key: 'or-cr', documentType: 'CERTIFICATE_OF_REGISTRATION', name: 'Certificate of registration', description: 'Required for pre-owned units.', isMandatory: true, conditionExpression: { op: 'eq', left: { fact: 'vehicleCondition' }, right: { value: 'USED' } }, sortOrder: 7 },
      { key: 'inspection', documentType: 'VEHICLE_INSPECTION_REPORT', name: 'Vehicle inspection report', isMandatory: true, conditionExpression: { op: 'eq', left: { fact: 'vehicleCondition' }, right: { value: 'USED' } }, sortOrder: 8 },
    ],
    rules: [
      { code: 'MIN_INCOME', name: 'Minimum income', expression: { op: 'gte', left: { fact: 'recognisedMonthlyIncome' }, right: { value: 40000 } }, effect: 'DECLINE', failureMessage: 'A recognised monthly income of at least PHP 40,000 is required.', priority: 30 },
      { code: 'MAX_DTI', name: 'Debt-to-income limit', expression: { op: 'lte', left: { fact: 'debtToIncomeRatio' }, right: { value: 0.4 } }, effect: 'DECLINE', failureMessage: 'Your total monthly obligations would exceed 40% of your income.', priority: 40 },
      { code: 'MAX_LTV', name: 'Loan-to-value limit', expression: { op: 'lte', left: { fact: 'loanToValueRatio' }, right: { value: 0.8 } }, effect: 'DECLINE', failureMessage: 'A down payment of at least 20% of the vehicle price is required.', priority: 45 },
      { code: 'VEHICLE_AGE', name: 'Vehicle age at maturity', expression: { op: 'lte', left: { fact: 'vehicleAgeAtMaturity' }, right: { value: 15 } }, effect: 'DECLINE', failureMessage: 'The vehicle would be older than 15 years at the end of the term.', priority: 55 },
    ],
  },

  // ---------------------------------------------------------------------------
  // Motorcycle loan — small ticket, flat rate, the most permissive credit box.
  // ---------------------------------------------------------------------------
  {
    code: 'ML-STD',
    name: 'Motorcycle Loan',
    category: 'MOTORCYCLE',
    description: 'Financing for brand-new motorcycle units.',
    sortOrder: 5,
    version: {
      currency: 'PHP',
      minAmount: '30000.0000',
      maxAmount: '250000.0000',
      amountStep: '1000.0000',
      minTermMonths: 6,
      maxTermMonths: 36,
      allowedTermMonths: [6, 12, 18, 24, 30, 36],
      interestMethod: 'FLAT',
      repaymentFrequency: 'MONTHLY',
      baseAnnualRate: '0.150000',
      minAnnualRate: '0.120000',
      maxAnnualRate: '0.220000',
      riskPricingAdjustments: { A: 0, B: 0.01, C: 0.02, D: 0.04, E: 0.06 },
      minAge: 18,
      maxAgeAtMaturity: 65,
      minMonthlyGrossIncome: '12000.0000',
      minEmploymentMonths: 6,
      maxDebtToIncomeRatio: '0.450000',
      maxLoanToValueRatio: '0.850000',
      minCreditScore: 500,
      requiresCollateral: true,
      requiresGuarantor: false,
      allowsCoBorrower: true,
      maxCoBorrowers: 1,
      allowsTrancheDisbursement: false,
      disburseToDealer: true,
      firstPaymentOffsetDays: 30,
      gracePeriodDays: 3,
      latePenaltyRate: '0.040000',
      latePenaltyGraceDays: 3,
      changeReason: 'Initial product configuration.',
    },
    fees: [
      { key: 'processing', type: 'PROCESSING', name: 'Processing fee', calculation: 'FIXED', timing: 'DEDUCTED_FROM_PROCEEDS', amount: '2500.0000', sortOrder: 1 },
      { key: 'chattel', type: 'CHATTEL_MORTGAGE', name: 'Chattel mortgage registration', calculation: 'FIXED', timing: 'DEDUCTED_FROM_PROCEEDS', amount: '2000.0000', sortOrder: 2 },
      { key: 'insurance', type: 'INSURANCE', name: 'Comprehensive insurance', calculation: 'PERCENTAGE_OF_COLLATERAL_VALUE', timing: 'CAPITALISED', rate: '0.030000', sortOrder: 3 },
      { key: 'late', type: 'LATE_PAYMENT', name: 'Late payment charge', calculation: 'PERCENTAGE_OF_INSTALMENT', timing: 'ON_EVENT', rate: '0.040000', minAmount: '100.0000', sortOrder: 4 },
    ],
    documents: [
      { key: 'gov-id', documentType: 'GOVERNMENT_ID', name: 'Government-issued ID', isMandatory: true, sortOrder: 1 },
      { key: 'proof-address', documentType: 'PROOF_OF_ADDRESS', name: 'Proof of address', isMandatory: true, maxAgeDays: 90, sortOrder: 2 },
      { key: 'proof-income', documentType: 'PAYSLIP', name: 'Proof of income', isMandatory: true, minCount: 1, maxAgeDays: 90, sortOrder: 3 },
      { key: 'quotation', documentType: 'DEALER_QUOTATION', name: 'Dealer quotation', isMandatory: true, maxAgeDays: 30, sortOrder: 4 },
    ],
    rules: [
      { code: 'AGE_MINIMUM', name: 'Minimum age', expression: { op: 'gte', left: { fact: 'applicantAge' }, right: { value: 18 } }, effect: 'BLOCK_SUBMISSION', failureMessage: 'Applicants must be at least 18 years old.', priority: 10 },
      { code: 'MIN_INCOME', name: 'Minimum income', expression: { op: 'gte', left: { fact: 'recognisedMonthlyIncome' }, right: { value: 12000 } }, effect: 'DECLINE', failureMessage: 'A recognised monthly income of at least PHP 12,000 is required.', priority: 30 },
      { code: 'MAX_DTI', name: 'Debt-to-income limit', expression: { op: 'lte', left: { fact: 'debtToIncomeRatio' }, right: { value: 0.45 } }, effect: 'DECLINE', failureMessage: 'Your total monthly obligations would exceed 45% of your income.', priority: 40 },
      { code: 'MAX_LTV', name: 'Loan-to-value limit', expression: { op: 'lte', left: { fact: 'loanToValueRatio' }, right: { value: 0.85 } }, effect: 'DECLINE', failureMessage: 'A down payment of at least 15% of the unit price is required.', priority: 45 },
    ],
  },
];

/**
 * Approval authority.
 *
 * The thresholds from the platform brief, as data. Raising a Credit Manager's
 * limit is an administrative act with an audit trail, not a deployment.
 */
export const SEED_APPROVAL_MATRIX = [
  {
    code: 'TIER-1-ANALYST',
    name: 'Credit Analyst — up to PHP 500,000',
    minAmount: '0.0000',
    maxAmount: '500000.0000',
    currency: 'PHP',
    requiredRoleCode: 'CREDIT_ANALYST',
    stepNumber: 1,
    requiredApprovals: 1,
    allowsSelfApproval: false,
    escalationHours: 24,
    escalationRoleCode: 'CREDIT_MANAGER',
  },
  {
    code: 'TIER-2-MANAGER',
    name: 'Credit Manager — PHP 500,001 to 5,000,000',
    minAmount: '500000.0001',
    maxAmount: '5000000.0000',
    currency: 'PHP',
    requiredRoleCode: 'CREDIT_MANAGER',
    stepNumber: 1,
    requiredApprovals: 1,
    allowsSelfApproval: false,
    escalationHours: 48,
    escalationRoleCode: 'CREDIT_COMMITTEE',
  },
  {
    code: 'TIER-3-COMMITTEE',
    name: 'Credit Committee — above PHP 5,000,000',
    minAmount: '5000000.0001',
    maxAmount: null,
    currency: 'PHP',
    requiredRoleCode: 'CREDIT_COMMITTEE',
    stepNumber: 1,
    // Two distinct committee members must sign off.
    requiredApprovals: 2,
    allowsSelfApproval: false,
    escalationHours: 72,
    escalationRoleCode: null,
  },
];
