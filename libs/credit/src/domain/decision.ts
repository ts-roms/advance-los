import { evaluate, type Expression, type Facts } from '@los/rules';

/**
 * The decision engine.
 *
 * Deterministic resolution of eligibility rule results into one outcome. No
 * model sits here and none may be added: per ADR-0006, a model contributes
 * *facts* (a score, a fraud signal) upstream of this function, and this function
 * decides. Same facts, same rules, same outcome — which is what makes a recorded
 * decision reproducible.
 */

/** Bumped whenever resolution semantics change, so old records stay attributable. */
export const DECISION_ENGINE_VERSION = 'decision-engine/1.0.0';

export interface EligibilityRule {
  code: string;
  name: string;
  expression: unknown;
  /** BLOCK_SUBMISSION | DECLINE | REFER | CONDITION | WARN */
  effect: string;
  failureMessage: string;
  priority: number;
}

export interface RuleEvaluation {
  code: string;
  name: string;
  effect: string;
  passed: boolean;
  failureMessage: string | null;
  /** Fact names the rule needed but the caller did not supply. */
  missingFacts: string[];
  /** The full evaluation trace, stored verbatim in the decision record. */
  trace: unknown;
}

export type DecisionOutcome = 'APPROVE' | 'DECLINE' | 'REFER' | 'CONDITIONAL_APPROVAL';

export interface DecisionResult {
  outcome: DecisionOutcome;
  /** Machine-readable primary reason; null on a clean approval. */
  reasonCode: string | null;
  /** Customer-facing explanation of the primary reason. */
  reasonText: string | null;
  /** Every rule evaluated, in priority order. Goes into the record verbatim. */
  rulesEvaluated: RuleEvaluation[];
  /** Codes of failed CONDITION rules, which become approval conditions. */
  conditionCodes: string[];
  engineVersion: string;
}

/**
 * Evaluates a product's rules against the assembled facts and resolves the
 * outcome.
 *
 * Resolution order is severity, not sequence:
 *
 *   any failed DECLINE / BLOCK_SUBMISSION  → DECLINE
 *   else any failed REFER                  → REFER
 *   else any failed CONDITION              → CONDITIONAL_APPROVAL
 *   else                                   → APPROVE
 *
 * Every rule is evaluated even after a decline is certain, because the record
 * must carry *all* the reasons — an applicant declined on DTI is entitled to
 * know their score also fell short, and an analyst reviewing the file needs the
 * complete picture, not the first failure.
 *
 * WARN failures never change the outcome; they travel in the record for the
 * reviewer.
 */
export function decide(rules: readonly EligibilityRule[], facts: Facts): DecisionResult {
  const ordered = [...rules].sort((a, b) => a.priority - b.priority || a.code.localeCompare(b.code));

  const evaluations: RuleEvaluation[] = ordered.map((rule) => {
    const result = evaluate(rule.expression as Expression, facts);
    return {
      code: rule.code,
      name: rule.name,
      effect: rule.effect,
      passed: result.passed,
      failureMessage: result.passed ? null : rule.failureMessage,
      missingFacts: result.missingFacts,
      trace: result.trace,
    };
  });

  const failed = evaluations.filter((evaluation) => !evaluation.passed);

  const firstBy = (...effects: string[]) =>
    failed.find((evaluation) => effects.includes(evaluation.effect)) ?? null;

  const decline = firstBy('DECLINE', 'BLOCK_SUBMISSION');
  const refer = firstBy('REFER');
  const condition = firstBy('CONDITION');

  let outcome: DecisionOutcome;
  let primary: RuleEvaluation | null;

  if (decline) {
    outcome = 'DECLINE';
    primary = decline;
  } else if (refer) {
    outcome = 'REFER';
    primary = refer;
  } else if (condition) {
    outcome = 'CONDITIONAL_APPROVAL';
    primary = condition;
  } else {
    outcome = 'APPROVE';
    primary = null;
  }

  return {
    outcome,
    reasonCode: primary?.code ?? null,
    reasonText: primary?.failureMessage ?? null,
    rulesEvaluated: evaluations,
    conditionCodes: failed
      .filter((evaluation) => evaluation.effect === 'CONDITION')
      .map((evaluation) => evaluation.code),
    engineVersion: DECISION_ENGINE_VERSION,
  };
}
