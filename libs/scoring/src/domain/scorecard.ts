import { createHash } from 'node:crypto';
import {
  ScoringRecommendation,
  type FeatureAttribution,
  type ScoringFeatures,
  type ScoringResult,
} from './scoring-provider';

/**
 * A logistic scorecard.
 *
 * ## What this is, exactly
 *
 * A linear model in log-odds space: each feature is transformed, centred, and
 * multiplied by a coefficient; the contributions are summed with an intercept;
 * the total is squashed through a logistic function into a probability of
 * default. This is the oldest and most explainable form a credit model takes,
 * and it is what most institutions actually run.
 *
 * ## What this is not
 *
 * **The coefficients below are hand-specified, not fitted.** They encode the
 * conventional direction and rough relative weight of each factor — debt burden
 * matters more than tenure, tenure matters more than age — but no data has been
 * used to estimate them and nothing has been calibrated against observed
 * defaults. `calibrated: false` travels with every result for that reason, and
 * the model version says `uncalibrated` out loud.
 *
 * This matters more than it might look. An uncalibrated score is not a
 * probability, whatever the units say: the *ordering* it produces is defensible,
 * the *number* is not. It must not reach a customer, and it must not be quoted
 * as a default rate. What it is good for is ranking files for human attention,
 * which is precisely the only thing ADR-0006 permits a model to do here.
 *
 * The port exists so this is replaceable. A trained model served from the
 * Python service slots in behind `ScoringProvider` and nothing in the credit
 * domain changes — which is the entire reason the boundary is drawn there.
 *
 * ## Why a scorecard rather than a stub
 *
 * A stub returning a constant would satisfy the wiring and teach nobody
 * anything. This genuinely scores: two different applicants get different
 * numbers, for reasons that show up in the attributions and can be argued with.
 * It is the same choice `MockPaymentProvider` makes — a real implementation of
 * the port whose honest limitation is stated rather than disguised.
 */

/** Bumped whenever a coefficient or transform changes, so old scores stay attributable. */
export const SCORECARD_VERSION = '0.1.0-uncalibrated';
export const SCORECARD_NAME = 'internal-scorecard';

/**
 * Where the model sits before any feature moves it.
 *
 * Chosen so that an applicant sitting exactly at every centring point scores
 * around 0.10 — a plausible portfolio-level default rate for unsecured consumer
 * lending, and the anchor everything else is expressed relative to.
 */
const INTERCEPT = -2.2;

/**
 * The coefficients, in log-odds per unit of the transformed feature.
 *
 * Signs are the whole content here: positive means the feature increases
 * modelled risk. Every one of these is conventional in direction, and every one
 * is a guess in magnitude.
 */
const COEFFICIENTS = {
  /** Per 1.00 of debt-to-income above the 0.35 centring point. */
  debtToIncome: 2.8,
  /** Per multiple of disposable income over the instalment, above 2×. */
  debtServiceCoverage: -0.45,
  /** Per year of employment tenure above 3, capped at 10. */
  employmentTenure: -0.18,
  /** Per multiple of annual income borrowed, above 1.5×. */
  loanToIncome: 0.3,
  /** Per year of term above 3. */
  term: 0.05,
  /** Per decade of age above 40. */
  age: -0.12,
} as const;

/**
 * Employment type as a flat adjustment in log-odds.
 *
 * A stable salary is the strongest single signal in unsecured lending, and
 * self-employment the weakest, because income verification is harder rather
 * than because the applicant is less creditworthy — a distinction worth
 * remembering before this is ever calibrated.
 */
const EMPLOYMENT_ADJUSTMENT: Readonly<Record<string, number>> = {
  REGULAR: -0.35,
  PERMANENT: -0.35,
  GOVERNMENT: -0.4,
  PROBATIONARY: 0.2,
  CONTRACTUAL: 0.15,
  PROJECT_BASED: 0.25,
  SELF_EMPLOYED: 0.25,
  OVERSEAS_WORKER: -0.1,
  RETIRED: 0.1,
  UNEMPLOYED: 0.6,
};

/** Bands on the resulting probability. Deliberately wide; see the note above. */
const FAVOURABLE_BELOW = 0.08;
const ADVERSE_ABOVE = 0.2;

interface Contribution {
  feature: string;
  value: string | number | null;
  logOdds: number;
}

/**
 * Scores a set of features.
 *
 * Pure and total: no clock, no randomness, no I/O. Every input arrives in the
 * argument, which is what makes "the same inputs give the same score" a property
 * of the function rather than a hope about its environment.
 */
export function scoreWithScorecard(features: ScoringFeatures): ScoringResult {
  const contributions: Contribution[] = [];

  // --- Debt burden -----------------------------------------------------------
  const dti = toNumber(features.debtToIncomeRatio);
  contributions.push({
    feature: 'debtToIncomeRatio',
    value: features.debtToIncomeRatio,
    logOdds: COEFFICIENTS.debtToIncome * (dti - 0.35),
  });

  // --- Headroom over the instalment ------------------------------------------
  // Capped at 6×: beyond that the applicant is comfortable and further headroom
  // says nothing, but an uncapped term would let one very large income swamp
  // every other signal in the model.
  const instalment = toNumber(features.proposedInstalment);
  const coverage =
    instalment > 0 ? Math.min(toNumber(features.disposableIncome) / instalment, 6) : 6;
  contributions.push({
    feature: 'debtServiceCoverage',
    value: coverage.toFixed(2),
    logOdds: COEFFICIENTS.debtServiceCoverage * (coverage - 2),
  });

  // --- Employment ------------------------------------------------------------
  const tenureYears = Math.min((features.employmentMonths ?? 0) / 12, 10);
  contributions.push({
    feature: 'employmentTenureYears',
    value: tenureYears.toFixed(1),
    logOdds: COEFFICIENTS.employmentTenure * (tenureYears - 3),
  });

  // An unknown employment type is treated as the worst case, not as neutral.
  // Missing information is not reassurance, and a model that scores an absent
  // fact as average is one that rewards incomplete applications.
  const employmentType = features.employmentType ?? 'UNEMPLOYED';
  contributions.push({
    feature: 'employmentType',
    value: employmentType,
    logOdds: EMPLOYMENT_ADJUSTMENT[employmentType] ?? 0.3,
  });

  // --- Exposure relative to income -------------------------------------------
  const annualIncome = toNumber(features.recognisedMonthlyIncome) * 12;
  const loanToIncome =
    annualIncome > 0 ? Math.min(toNumber(features.requestedAmount) / annualIncome, 10) : 10;
  contributions.push({
    feature: 'loanToAnnualIncome',
    value: loanToIncome.toFixed(2),
    logOdds: COEFFICIENTS.loanToIncome * (loanToIncome - 1.5),
  });

  // --- Term ------------------------------------------------------------------
  const termYears = features.requestedTermMonths / 12;
  contributions.push({
    feature: 'termYears',
    value: termYears.toFixed(1),
    logOdds: COEFFICIENTS.term * (termYears - 3),
  });

  // --- Age -------------------------------------------------------------------
  // Present because age genuinely predicts, and flagged here because it is a
  // protected characteristic in several jurisdictions. It is in the model only
  // as long as the product's own eligibility rules already gate on age; if this
  // is ever calibrated, this is the first coefficient to justify or drop.
  contributions.push({
    feature: 'applicantAge',
    value: features.applicantAge,
    logOdds: COEFFICIENTS.age * ((features.applicantAge - 40) / 10),
  });

  const total = contributions.reduce((sum, entry) => sum + entry.logOdds, INTERCEPT);
  const probability = logistic(total);

  return {
    modelName: SCORECARD_NAME,
    modelVersion: SCORECARD_VERSION,
    score: probability.toFixed(6),
    baseline: logistic(INTERCEPT).toFixed(6),
    recommendation: bandFor(probability),
    attributions: contributions.map(toAttribution),
    inputHash: hashFeatures(features),
    calibrated: false,
  };
}

function toAttribution(contribution: Contribution): FeatureAttribution {
  // A contribution too small to change the sixth decimal place of the score is
  // reported as neutral rather than as a direction, so an explanation does not
  // claim a factor mattered when it did not.
  const negligible = Math.abs(contribution.logOdds) < 0.005;

  return {
    feature: contribution.feature,
    value: contribution.value,
    contribution: contribution.logOdds.toFixed(6),
    direction: negligible
      ? 'NEUTRAL'
      : contribution.logOdds > 0
        ? 'INCREASES_RISK'
        : 'REDUCES_RISK',
  };
}

function bandFor(probability: number): ScoringRecommendation {
  if (probability < FAVOURABLE_BELOW) return ScoringRecommendation.FAVOURABLE;
  if (probability > ADVERSE_ABOVE) return ScoringRecommendation.ADVERSE;
  return ScoringRecommendation.NEUTRAL;
}

/**
 * The logistic function, clamped away from certainty.
 *
 * At the extremes the arithmetic saturates: a log-odds of 30 gives a
 * probability that rounds to exactly `1.000000` at the stored precision. A model
 * reporting a default probability of 1 is claiming it is certain, and no model
 * is — the number would be quoted, and a file would be refused on a certainty
 * that is an artefact of rounding a large sum.
 *
 * The bound is the smallest value the `Decimal(9,6)` column can distinguish from
 * the endpoint, so nothing is lost that could have been stored anyway.
 */
function logistic(logOdds: number): number {
  const probability = 1 / (1 + Math.exp(-logOdds));
  return Math.min(Math.max(probability, 0.000001), 0.999999);
}

/**
 * Parses a decimal string for the model.
 *
 * `Number` rather than `parseFloat`: `parseFloat('12abc')` is 12, which turns a
 * malformed input into a plausible-looking score. `Number` gives `NaN`, and the
 * guard below turns that into zero rather than letting it propagate into a
 * probability that renders as "NaN%" on a credit file.
 */
function toNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * A stable hash of exactly what was scored.
 *
 * Keys are sorted so that two structurally identical feature sets hash the same
 * regardless of construction order — otherwise the hash would record how the
 * object was built rather than what it contained.
 */
export function hashFeatures(features: ScoringFeatures): string {
  const canonical = JSON.stringify(
    Object.fromEntries(Object.entries(features).sort(([a], [b]) => a.localeCompare(b))),
  );
  return createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}
