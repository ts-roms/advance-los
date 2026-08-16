import { describe, expect, it } from 'vitest';
import { applyAdvisoryOverlay, AdvisoryEffect, MODEL_REFERRAL_CODE } from './advisory';
import type { AdvisorySignal } from './advisory';
import type { DecisionOutcome, DecisionResult } from './decision';

/**
 * The containment rule from ADR-0006, as a test.
 *
 * *A model may cause a REFER, but may never be the sole cause of an APPROVE or a
 * DECLINE.* The exhaustive matrix below is the check: every combination of
 * policy outcome and recommendation, with exactly one transition permitted among
 * the twelve.
 */

function decisionWith(outcome: DecisionOutcome): DecisionResult {
  return {
    outcome,
    reasonCode: outcome === 'APPROVE' ? null : 'SOME_RULE',
    reasonText: outcome === 'APPROVE' ? null : 'A rule failed.',
    rulesEvaluated: [],
    conditionCodes: [],
    engineVersion: 'decision-engine/1.0.0',
  };
}

function advisoryWith(recommendation: AdvisorySignal['recommendation']): AdvisorySignal {
  return {
    modelName: 'internal-scorecard',
    modelVersion: '0.1.0-uncalibrated',
    score: '0.310000',
    recommendation,
    calibrated: false,
  };
}

const OUTCOMES: DecisionOutcome[] = ['APPROVE', 'CONDITIONAL_APPROVAL', 'REFER', 'DECLINE'];
const RECOMMENDATIONS: AdvisorySignal['recommendation'][] = ['FAVOURABLE', 'NEUTRAL', 'ADVERSE'];

describe('the model can only ever escalate to human review', () => {
  it('never produces an APPROVE the policy did not already reach', () => {
    for (const outcome of OUTCOMES) {
      for (const recommendation of RECOMMENDATIONS) {
        const result = applyAdvisoryOverlay(decisionWith(outcome), advisoryWith(recommendation));
        if (result.outcome === 'APPROVE') {
          expect(outcome).toBe('APPROVE');
        }
      }
    }
  });

  it('never produces a DECLINE the policy did not already reach', () => {
    for (const outcome of OUTCOMES) {
      for (const recommendation of RECOMMENDATIONS) {
        const result = applyAdvisoryOverlay(decisionWith(outcome), advisoryWith(recommendation));
        if (result.outcome === 'DECLINE') {
          expect(outcome).toBe('DECLINE');
        }
      }
    }
  });

  it('only ever changes an outcome to REFER', () => {
    for (const outcome of OUTCOMES) {
      for (const recommendation of RECOMMENDATIONS) {
        const result = applyAdvisoryOverlay(decisionWith(outcome), advisoryWith(recommendation));
        if (result.outcome !== outcome) {
          expect(result.outcome).toBe('REFER');
          expect(result.effect).toBe(AdvisoryEffect.REFERRED);
        }
      }
    }
  });

  it('changes nothing at all unless the recommendation is adverse', () => {
    for (const outcome of OUTCOMES) {
      for (const recommendation of ['FAVOURABLE', 'NEUTRAL'] as const) {
        const result = applyAdvisoryOverlay(decisionWith(outcome), advisoryWith(recommendation));
        expect(result.outcome).toBe(outcome);
        expect(result.effect).toBe(AdvisoryEffect.NO_CHANGE);
      }
    }
  });
});

describe('the one permitted transition', () => {
  it('refers a policy approval on an adverse recommendation', () => {
    const result = applyAdvisoryOverlay(decisionWith('APPROVE'), advisoryWith('ADVERSE'));
    expect(result.outcome).toBe('REFER');
    expect(result.effect).toBe(AdvisoryEffect.REFERRED);
    expect(result.reasonCode).toBe(MODEL_REFERRAL_CODE);
  });

  it('refers a conditional approval on an adverse recommendation', () => {
    expect(
      applyAdvisoryOverlay(decisionWith('CONDITIONAL_APPROVAL'), advisoryWith('ADVERSE')).outcome,
    ).toBe('REFER');
  });

  it('gives the applicant a reason that does not blame the model', () => {
    // "The model said so" is not a reason anyone has to accept. What the file
    // gets is "a person will look at this", which is what actually happens.
    const result = applyAdvisoryOverlay(decisionWith('APPROVE'), advisoryWith('ADVERSE'));
    expect(result.reasonText).toMatch(/analyst will look at this/);
  });

  it('leaves a decline alone rather than piling on a second reason', () => {
    const result = applyAdvisoryOverlay(decisionWith('DECLINE'), advisoryWith('ADVERSE'));
    expect(result.outcome).toBe('DECLINE');
    expect(result.reasonCode).toBeNull();
  });

  it('leaves a referral alone — it is already going to a human', () => {
    const result = applyAdvisoryOverlay(decisionWith('REFER'), advisoryWith('ADVERSE'));
    expect(result.effect).toBe(AdvisoryEffect.NO_CHANGE);
  });
});

describe('with no model', () => {
  it('leaves every outcome untouched and says so', () => {
    // ADR-0006 requires that origination runs on deterministic policy alone.
    for (const outcome of OUTCOMES) {
      const result = applyAdvisoryOverlay(decisionWith(outcome), null);
      expect(result.outcome).toBe(outcome);
      expect(result.effect).toBe(AdvisoryEffect.NOT_SCORED);
    }
  });

  it('distinguishes "not scored" from "scored and unchanged"', () => {
    // Both leave the outcome alone, and only one of them means the model agreed.
    // Collapsing them would make model coverage unmeasurable.
    expect(applyAdvisoryOverlay(decisionWith('APPROVE'), null).effect).toBe(
      AdvisoryEffect.NOT_SCORED,
    );
    expect(applyAdvisoryOverlay(decisionWith('APPROVE'), advisoryWith('NEUTRAL')).effect).toBe(
      AdvisoryEffect.NO_CHANGE,
    );
  });
});
