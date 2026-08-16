import { describe, expect, it } from 'vitest';
import { hashFeatures, SCORECARD_VERSION, scoreWithScorecard } from './scorecard';
import type { ScoringFeatures } from './scoring-provider';

/**
 * The properties the credit domain relies on.
 *
 * A decision is reproduced years later by re-running it, so a scorer that drifts
 * makes that impossible; and an explanation that does not reconcile to the score
 * is decoration rather than evidence. Both are stated as tests here rather than
 * left as intentions in a comment.
 */

const baseline: ScoringFeatures = {
  applicantAge: 40,
  employmentType: 'REGULAR',
  employmentMonths: 36,
  recognisedMonthlyIncome: '50000.0000',
  debtToIncomeRatio: '0.350000',
  disposableIncome: '20000.0000',
  proposedInstalment: '10000.0000',
  requestedAmount: '900000.0000',
  requestedTermMonths: 36,
  productCode: 'PL-STD',
  currency: 'PHP',
};

function score(overrides: Partial<ScoringFeatures> = {}) {
  return scoreWithScorecard({ ...baseline, ...overrides });
}

describe('determinism', () => {
  it('gives the same score for the same features, every time', () => {
    const first = score();
    const second = score();
    const third = scoreWithScorecard({ ...baseline });

    expect(first.score).toBe(second.score);
    expect(first.score).toBe(third.score);
    expect(first.inputHash).toBe(third.inputHash);
  });

  it('does not depend on the order the features were assembled in', () => {
    // The hash records what was scored, not how the object was built.
    const reordered: ScoringFeatures = {
      currency: baseline.currency,
      productCode: baseline.productCode,
      requestedTermMonths: baseline.requestedTermMonths,
      requestedAmount: baseline.requestedAmount,
      proposedInstalment: baseline.proposedInstalment,
      disposableIncome: baseline.disposableIncome,
      debtToIncomeRatio: baseline.debtToIncomeRatio,
      recognisedMonthlyIncome: baseline.recognisedMonthlyIncome,
      employmentMonths: baseline.employmentMonths,
      employmentType: baseline.employmentType,
      applicantAge: baseline.applicantAge,
    };

    expect(hashFeatures(reordered)).toBe(hashFeatures(baseline));
    expect(score().score).toBe(scoreWithScorecard(reordered).score);
  });

  it('changes the hash when any scored feature changes', () => {
    expect(hashFeatures({ ...baseline, applicantAge: 41 })).not.toBe(hashFeatures(baseline));
  });

  it('stamps the version that produced the score', () => {
    // Without this, a score cannot be attributed to the coefficients that made
    // it, and reproducing an old decision becomes guesswork.
    expect(score().modelVersion).toBe(SCORECARD_VERSION);
  });

  it('reports itself as uncalibrated', () => {
    // The coefficients are hand-specified. A consumer must be able to tell.
    expect(score().calibrated).toBe(false);
    expect(score().modelVersion).toContain('uncalibrated');
  });
});

describe('explanation', () => {
  it('reconciles: the attributions and the baseline reproduce the score', () => {
    const result = score({ debtToIncomeRatio: '0.500000' });

    const contributions = result.attributions.reduce(
      (sum, attribution) => sum + Number(attribution.contribution),
      0,
    );

    // The baseline is a probability, so it is converted back to log-odds before
    // the contributions are added — then squashed again. If this drifts, the
    // explanation is no longer an explanation of *this* score.
    const baselineLogOdds = Math.log(Number(result.baseline) / (1 - Number(result.baseline)));
    const reconstructed = 1 / (1 + Math.exp(-(baselineLogOdds + contributions)));

    // Five places, not six. Both the score and the baseline are stored at six,
    // and taking the log-odds of a rounded baseline magnifies that rounding by
    // roughly 1/p(1−p) before it comes back through the logistic. The residual
    // is the storage precision, not a defect in the explanation — asserting six
    // here would be asserting something the stored record cannot support.
    expect(reconstructed).toBeCloseTo(Number(result.score), 5);
  });

  it('names every feature it scored on', () => {
    const features = score().attributions.map((attribution) => attribution.feature);
    expect(features).toEqual([
      'debtToIncomeRatio',
      'debtServiceCoverage',
      'employmentTenureYears',
      'employmentType',
      'loanToAnnualIncome',
      'termYears',
      'applicantAge',
    ]);
  });

  it('records the value the model actually saw, not the raw input', () => {
    const coverage = score().attributions.find((a) => a.feature === 'debtServiceCoverage');
    // 20000 disposable over a 10000 instalment.
    expect(coverage?.value).toBe('2.00');
  });

  it('marks a contribution too small to matter as neutral rather than directional', () => {
    // At the centring point the term contributes nothing, and saying it
    // "reduces risk" would be a claim the arithmetic does not support.
    const term = score({ requestedTermMonths: 36 }).attributions.find(
      (a) => a.feature === 'termYears',
    );
    expect(term?.direction).toBe('NEUTRAL');
  });
});

describe('direction of each factor', () => {
  it('scores a heavier debt burden as riskier', () => {
    expect(Number(score({ debtToIncomeRatio: '0.600000' }).score)).toBeGreaterThan(
      Number(score({ debtToIncomeRatio: '0.200000' }).score),
    );
  });

  it('scores more headroom over the instalment as safer', () => {
    expect(Number(score({ disposableIncome: '40000.0000' }).score)).toBeLessThan(
      Number(score({ disposableIncome: '12000.0000' }).score),
    );
  });

  it('scores longer employment as safer', () => {
    expect(Number(score({ employmentMonths: 120 }).score)).toBeLessThan(
      Number(score({ employmentMonths: 3 }).score),
    );
  });

  it('scores borrowing a larger multiple of income as riskier', () => {
    expect(Number(score({ requestedAmount: '3000000.0000' }).score)).toBeGreaterThan(
      Number(score({ requestedAmount: '300000.0000' }).score),
    );
  });

  it('treats an unknown employment type as the worst case, not as neutral', () => {
    // Missing information is not reassurance. A model that scores an absent
    // fact as average rewards an incomplete application.
    const unknown = Number(score({ employmentType: null }).score);
    const regular = Number(score({ employmentType: 'REGULAR' }).score);
    expect(unknown).toBeGreaterThan(regular);
  });
});

describe('bounds', () => {
  it('always produces a probability between 0 and 1', () => {
    const extremes: Partial<ScoringFeatures>[] = [
      { debtToIncomeRatio: '9.999999', requestedAmount: '99999999.0000', employmentMonths: 0 },
      { debtToIncomeRatio: '0.000000', disposableIncome: '9999999.0000', employmentMonths: 600 },
      { applicantAge: 18 },
      { applicantAge: 99 },
    ];

    for (const overrides of extremes) {
      const value = Number(score(overrides).score);
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('never reports certainty, however extreme the inputs', () => {
    // A default probability of exactly 1 is a claim no model can support, and
    // at these inputs the arithmetic saturates into one without the clamp.
    const saturated = score({
      debtToIncomeRatio: '9.999999',
      requestedAmount: '99999999.0000',
      employmentMonths: 0,
      employmentType: 'UNEMPLOYED',
      disposableIncome: '0.0000',
    });
    expect(saturated.score).toBe('0.999999');
  });

  it('survives a malformed decimal without producing NaN', () => {
    // `parseFloat('12abc')` would be 12 — a plausible-looking score from
    // nonsense. `Number` gives NaN, and the guard turns that into zero.
    const result = score({ debtToIncomeRatio: 'not-a-number' });
    expect(Number.isFinite(Number(result.score))).toBe(true);
  });

  it('does not divide by a zero instalment', () => {
    const result = score({ proposedInstalment: '0.0000' });
    expect(Number.isFinite(Number(result.score))).toBe(true);
  });
});

describe('recommendation bands', () => {
  it('calls a strong applicant favourable', () => {
    expect(
      score({
        debtToIncomeRatio: '0.100000',
        disposableIncome: '60000.0000',
        employmentMonths: 120,
        requestedAmount: '200000.0000',
      }).recommendation,
    ).toBe('FAVOURABLE');
  });

  it('calls a stretched applicant adverse', () => {
    expect(
      score({
        debtToIncomeRatio: '0.700000',
        disposableIncome: '2000.0000',
        employmentMonths: 2,
        employmentType: 'PROJECT_BASED',
        requestedAmount: '2500000.0000',
      }).recommendation,
    ).toBe('ADVERSE');
  });
});
