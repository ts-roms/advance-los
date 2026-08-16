import type { DecisionOutcome, DecisionResult } from './decision';

/**
 * Where a model's recommendation meets a policy decision.
 *
 * ADR-0006 states the rule in prose: *a model may cause a REFER, but may never
 * be the sole cause of an APPROVE or a DECLINE.* Prose is not enforcement. This
 * function is the enforcement, and it is written so that the rule is a property
 * of the code rather than a thing reviewers have to keep noticing.
 *
 * The whole of the mechanism is the transition table below. There is exactly one
 * transition — `APPROVE` or `CONDITIONAL_APPROVAL` becoming `REFER` — and no
 * input to this function can produce any other. A model cannot rescue a decline,
 * cannot manufacture an approval, and cannot make a referral worse. The most it
 * can do is put a file in front of a person.
 *
 * That containment is what makes an uncalibrated model tolerable here. Its worst
 * failure mode is referring files that did not need referring, which costs
 * analyst time and shows up immediately in queue volume — not a wrong answer
 * given to a customer with a reason nobody can defend.
 */

export const AdvisoryEffect = {
  /** No model ran, so nothing changed. Policy-only decisioning. */
  NOT_SCORED: 'NOT_SCORED',
  /** The model ran and the outcome stands. */
  NO_CHANGE: 'NO_CHANGE',
  /** An adverse recommendation moved a passing file to human review. */
  REFERRED: 'REFERRED',
} as const;
export type AdvisoryEffect = (typeof AdvisoryEffect)[keyof typeof AdvisoryEffect];

export interface AdvisorySignal {
  modelName: string;
  modelVersion: string;
  score: string;
  recommendation: 'FAVOURABLE' | 'NEUTRAL' | 'ADVERSE';
  calibrated: boolean;
}

export interface AdvisoryOutcome {
  outcome: DecisionOutcome;
  effect: AdvisoryEffect;
  /** Set only when the effect is REFERRED, and stored as the decision's reason. */
  reasonCode: string | null;
  reasonText: string | null;
}

/** The reason code recorded when a model refers a file. */
export const MODEL_REFERRAL_CODE = 'MODEL_ADVERSE_RECOMMENDATION';

/**
 * Applies the advisory overlay to a policy outcome.
 *
 * Pure, and total over its inputs — every outcome is handled explicitly rather
 * than by a default branch, so adding a fifth `DecisionOutcome` fails to compile
 * here instead of silently falling through to "unchanged".
 */
export function applyAdvisoryOverlay(
  decision: DecisionResult,
  advisory: AdvisorySignal | null,
): AdvisoryOutcome {
  if (advisory === null) {
    return {
      outcome: decision.outcome,
      effect: AdvisoryEffect.NOT_SCORED,
      reasonCode: null,
      reasonText: null,
    };
  }

  const unchanged: AdvisoryOutcome = {
    outcome: decision.outcome,
    effect: AdvisoryEffect.NO_CHANGE,
    reasonCode: null,
    reasonText: null,
  };

  // Only an adverse recommendation does anything at all. A favourable one is
  // deliberately inert: letting a model soften a policy outcome is precisely
  // the direction ADR-0006 forbids, and it is the direction commercial pressure
  // will eventually push for.
  if (advisory.recommendation !== 'ADVERSE') {
    return unchanged;
  }

  switch (decision.outcome) {
    case 'APPROVE':
    case 'CONDITIONAL_APPROVAL':
      return {
        outcome: 'REFER',
        effect: AdvisoryEffect.REFERRED,
        reasonCode: MODEL_REFERRAL_CODE,
        reasonText:
          'The application meets policy, but the risk model flagged it for review. ' +
          'A credit analyst will look at this personally.',
      };

    // DECLINE: already declined on a stated rule. Adding a model reason on top
    //   would give the applicant a second reason they cannot contest, for no
    //   change in outcome.
    // REFER: already going to a human, which is the most the model can ask for.
    case 'DECLINE':
    case 'REFER':
      return unchanged;
  }
}
