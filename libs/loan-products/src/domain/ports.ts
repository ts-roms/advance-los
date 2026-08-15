import type { LoanProductCategory } from '@los/shared';
import type { QuoteProductTerms } from './quote';

/**
 * Ports for the product catalogue.
 *
 * The application layer depends on these interfaces; the Prisma implementations
 * live in `../infrastructure/`. The lint rules stop anything in `domain/` or
 * `application/` from importing the ORM, which is what keeps the pricing logic
 * testable without a database.
 */

export interface ProductSummary {
  id: string;
  code: string;
  name: string;
  category: LoanProductCategory;
  description: string | null;
  sortOrder: number;
}

export interface DocumentRequirementSummary {
  id: string;
  documentType: string;
  name: string;
  description: string | null;
  isMandatory: boolean;
  appliesToPartyRole: string | null;
  /** Rule-engine expression; null means unconditionally required. */
  conditionExpression: unknown;
  maxAgeDays: number | null;
  minCount: number;
  sortOrder: number;
}

export interface EligibilityRuleSummary {
  code: string;
  name: string;
  description: string | null;
  expression: unknown;
  effect: string;
  failureMessage: string;
  priority: number;
}

/**
 * A product version and everything needed to quote and assess against it.
 *
 * Carries `versionId` because an application pins the exact version it was
 * quoted under — see ADR-0004.
 */
export interface EffectiveProductVersion {
  versionId: string;
  versionNumber: number;
  product: ProductSummary;
  terms: QuoteProductTerms;
  /** Eligibility thresholds, as facts for the rule engine. */
  thresholds: {
    minAge: number;
    maxAgeAtMaturity: number;
    minMonthlyGrossIncome: string;
    minEmploymentMonths: number;
    minBusinessYears: number | null;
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
  // Fees live on `terms.fees` — the quote function needs them there, and a
  // second copy here would be one more thing to keep in step.
  documentRequirements: DocumentRequirementSummary[];
  eligibilityRules: EligibilityRuleSummary[];
}

export interface ProductRepository {
  /** Products currently offered, in display order. */
  listActiveProducts(): Promise<ProductSummary[]>;

  /**
   * Looks up a product by code, regardless of whether it has an effective
   * version. Exists so the caller can tell "no such product" (a bad URL) from
   * "temporarily not accepting applications" (a state worth explaining).
   */
  findProductByCode(productCode: string): Promise<ProductSummary | null>;

  /**
   * The version in force for a product at a given instant.
   *
   * Returns null when the product exists but has no effective version — which
   * means "temporarily not accepting applications", and is different from the
   * product not existing at all.
   */
  findEffectiveVersion(productCode: string, at: Date): Promise<EffectiveProductVersion | null>;

  /** Loads a pinned version by id, regardless of whether it is still current. */
  findVersionById(versionId: string): Promise<EffectiveProductVersion | null>;
}

export const PRODUCT_REPOSITORY = Symbol('ProductRepository');
