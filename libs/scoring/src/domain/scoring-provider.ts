/**
 * The credit scoring abstraction.
 *
 * A model contributes a **recommendation**, never a decision. ADR-0006 puts it
 * plainly: a model may cause a file to be referred to a human, and may never be
 * the sole cause of an approval or a decline. This port is where that boundary
 * is drawn — everything on the other side of it produces a number and an
 * explanation, and nothing on the other side of it gets to act on them.
 *
 * Three properties every implementation must hold, because the credit domain
 * relies on them rather than hoping for them:
 *
 * - **Deterministic.** The same features under the same model version must
 *   produce the same score, forever. A decision is reproduced years later by
 *   re-running it, and a scorer that drifts makes that impossible.
 * - **Explaining, not asserting.** A score without attributions cannot support
 *   an adverse action notice, and "the model said so" is not a reason a customer
 *   or a regulator has to accept.
 * - **Failing, not hanging.** An unavailable or slow scorer must degrade
 *   origination to policy-only decisioning, never take it down. The caller
 *   enforces a timeout; implementations should not retry internally.
 */

/**
 * The features a scorer sees.
 *
 * Enumerated explicitly rather than passing the assessment's fact bag. Two
 * reasons, and the second is the important one: a model that silently starts
 * consuming a new fact changes its own inputs without a version bump, and a
 * fact bag is exactly how a protected characteristic reaches a model nobody
 * intended to give it. What is not on this list cannot be scored on.
 *
 * Monetary values are decimal strings, never numbers (ADR-0003).
 */
export interface ScoringFeatures {
  applicantAge: number;
  employmentType: string | null;
  employmentMonths: number | null;
  /** After the product's income haircuts. */
  recognisedMonthlyIncome: string;
  /** Decimal fraction, e.g. `0.42`. */
  debtToIncomeRatio: string;
  disposableIncome: string;
  proposedInstalment: string;
  requestedAmount: string;
  requestedTermMonths: number;
  productCode: string;
  currency: string;
}

export interface ScoringRequest {
  features: ScoringFeatures;
}

/**
 * One feature's contribution to the score.
 *
 * `contribution` is in the model's own additive units — log-odds for a
 * scorecard — and the contributions plus the baseline must reconcile to the
 * score. A set of attributions that does not add up is decoration rather than
 * an explanation, and is worse than none because it looks like evidence.
 */
export interface FeatureAttribution {
  feature: string;
  /** The value the model actually saw, as presented to it. */
  value: string | number | null;
  /** Signed. Positive increases modelled risk. */
  contribution: string;
  direction: 'INCREASES_RISK' | 'REDUCES_RISK' | 'NEUTRAL';
}

/**
 * What the model would suggest, if it were allowed to suggest anything.
 *
 * Deliberately not spelled `APPROVE` / `DECLINE`. Those words belong to
 * `DecisionOutcome`, and a recommendation that shares its vocabulary with a
 * decision is one somebody will eventually wire straight through.
 */
export const ScoringRecommendation = {
  FAVOURABLE: 'FAVOURABLE',
  NEUTRAL: 'NEUTRAL',
  ADVERSE: 'ADVERSE',
} as const;
export type ScoringRecommendation =
  (typeof ScoringRecommendation)[keyof typeof ScoringRecommendation];

export interface ScoringResult {
  modelName: string;
  modelVersion: string;
  /** Modelled probability of default, `0`–`1`, as a decimal string. */
  score: string;
  recommendation: ScoringRecommendation;
  /** The model's output before any feature moved it. */
  baseline: string;
  attributions: FeatureAttribution[];
  /**
   * A hash of the exact features scored.
   *
   * Stored with the result so that "the same inputs give the same score" is
   * checkable from the record alone, without reconstructing what the inputs
   * probably were.
   */
  inputHash: string;
  /**
   * Whether the coefficients have been fitted and calibrated against observed
   * outcomes.
   *
   * On the interface rather than left to a naming convention, because a
   * reviewer reading a recommendation has to be able to tell, and because an
   * uncalibrated score reaching a customer-facing adverse action notice is the
   * specific harm ADR-0006 exists to prevent.
   */
  calibrated: boolean;
}

export interface ScoringProvider {
  readonly name: string;
  readonly version: string;
  score(request: ScoringRequest): Promise<ScoringResult>;
}

export const SCORING_PROVIDER = Symbol('ScoringProvider');
