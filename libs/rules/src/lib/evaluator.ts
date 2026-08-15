import { Decimal } from 'decimal.js';
import {
  MAX_EXPRESSION_DEPTH,
  RuleEvaluationError,
  type EvaluationResult,
  type EvaluationStep,
  type Expression,
  type FactValue,
  type Facts,
  type Operand,
} from './expression';

/**
 * Evaluates a rule expression against a set of facts.
 *
 * Pure and synchronous. Given the same expression and the same facts it returns
 * the same result and the same trace, which is what makes a recorded decision
 * reproducible years later — see ADR-0004.
 */

interface ResolvedOperand {
  value: FactValue;
  /** Fact name when the operand referenced one, for the trace. */
  factName?: string;
  missing: boolean;
}

function resolveOperand(operand: Operand, facts: Facts): ResolvedOperand {
  if ('value' in operand) {
    return { value: operand.value, missing: false };
  }
  const present = Object.prototype.hasOwnProperty.call(facts, operand.fact);
  return {
    value: present ? facts[operand.fact] : undefined,
    factName: operand.fact,
    missing: !present || facts[operand.fact] === undefined,
  };
}

function recordInput(inputs: Record<string, FactValue>, resolved: ResolvedOperand): void {
  if (resolved.factName) {
    inputs[resolved.factName] = resolved.value;
  }
}

/**
 * Numeric comparison, exact.
 *
 * Both sides go through Decimal. A DTI of 0.4000001 against a 0.40 limit must
 * compare as greater — with floats it may not, and the applicant is approved on
 * a rounding artefact.
 */
function compareValues(left: FactValue, right: FactValue): number | null {
  if (left === null || left === undefined || right === null || right === undefined) {
    return null;
  }

  if (typeof left === 'boolean' || typeof right === 'boolean') {
    return null;
  }

  const leftNumeric = toDecimal(left);
  const rightNumeric = toDecimal(right);
  if (leftNumeric && rightNumeric) {
    return leftNumeric.comparedTo(rightNumeric);
  }

  if (typeof left === 'string' && typeof right === 'string') {
    return left === right ? 0 : left < right ? -1 : 1;
  }

  return null;
}

function toDecimal(value: FactValue): Decimal | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? new Decimal(value) : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    try {
      const decimal = new Decimal(value);
      return decimal.isFinite() ? decimal : null;
    } catch {
      return null;
    }
  }
  return null;
}

function looseEquals(left: FactValue, right: FactValue): boolean {
  if (left === null || left === undefined || right === null || right === undefined) {
    return left === right || (left == null && right == null);
  }
  if (typeof left === 'boolean' || typeof right === 'boolean') {
    return left === right;
  }
  const comparison = compareValues(left, right);
  return comparison === 0;
}

/**
 * Evaluates `expression` against `facts`.
 *
 * **Missing facts fail closed.** A comparison against an absent fact evaluates
 * to `false` and is recorded in `missingFacts`, rather than being skipped. The
 * alternative — treating an unknown fact as satisfied — means an incomplete
 * application silently passes an eligibility rule, which is the single most
 * dangerous default this engine could have.
 */
export function evaluate(expression: Expression, facts: Facts): EvaluationResult {
  const missingFacts = new Set<string>();
  const trace = evaluateNode(expression, facts, missingFacts, 0);
  return {
    passed: trace.result,
    trace,
    missingFacts: [...missingFacts].sort(),
  };
}

function evaluateNode(
  expression: Expression,
  facts: Facts,
  missingFacts: Set<string>,
  depth: number,
): EvaluationStep {
  if (depth > MAX_EXPRESSION_DEPTH) {
    throw new RuleEvaluationError(
      `Expression nests deeper than the limit of ${MAX_EXPRESSION_DEPTH}.`,
    );
  }

  const inputs: Record<string, FactValue> = {};

  switch (expression.op) {
    case 'always':
      return { op: 'always', inputs, result: expression.value };

    case 'and': {
      const children = expression.operands.map((operand) =>
        evaluateNode(operand, facts, missingFacts, depth + 1),
      );
      // Every child is evaluated even once one has failed. Short-circuiting
      // would be faster but would leave the trace incomplete, and the trace is
      // what tells a declined applicant *all* the reasons rather than the first.
      return { op: 'and', inputs, result: children.every((child) => child.result), children };
    }

    case 'or': {
      const children = expression.operands.map((operand) =>
        evaluateNode(operand, facts, missingFacts, depth + 1),
      );
      return { op: 'or', inputs, result: children.some((child) => child.result), children };
    }

    case 'not': {
      const child = evaluateNode(expression.operand, facts, missingFacts, depth + 1);
      return { op: 'not', inputs, result: !child.result, children: [child] };
    }

    case 'exists': {
      const present =
        Object.prototype.hasOwnProperty.call(facts, expression.fact) &&
        facts[expression.fact] !== undefined &&
        facts[expression.fact] !== null;
      inputs[expression.fact] = facts[expression.fact];
      return { op: 'exists', inputs, result: present };
    }

    case 'matches': {
      const left = resolveOperand(expression.left, facts);
      recordInput(inputs, left);
      if (left.missing) {
        if (left.factName) missingFacts.add(left.factName);
        return { op: 'matches', inputs, result: false, error: 'Fact not provided.' };
      }
      if (typeof left.value !== 'string') {
        return { op: 'matches', inputs, result: false, error: 'Value is not a string.' };
      }
      try {
        return { op: 'matches', inputs, result: new RegExp(expression.pattern).test(left.value) };
      } catch {
        return { op: 'matches', inputs, result: false, error: 'Invalid pattern.' };
      }
    }

    case 'between': {
      const value = resolveOperand(expression.value, facts);
      const min = resolveOperand(expression.min, facts);
      const max = resolveOperand(expression.max, facts);
      for (const operand of [value, min, max]) {
        recordInput(inputs, operand);
        if (operand.missing && operand.factName) missingFacts.add(operand.factName);
      }
      if (value.missing || min.missing || max.missing) {
        return { op: 'between', inputs, result: false, error: 'Fact not provided.' };
      }
      const lower = compareValues(value.value, min.value);
      const upper = compareValues(value.value, max.value);
      if (lower === null || upper === null) {
        return { op: 'between', inputs, result: false, error: 'Values are not comparable.' };
      }
      // Inclusive at both ends: a product's min and max amounts are attainable
      // values, not open bounds.
      return { op: 'between', inputs, result: lower >= 0 && upper <= 0 };
    }

    case 'in':
    case 'nin': {
      const left = resolveOperand(expression.left, facts);
      const right = resolveOperand(expression.right, facts);
      recordInput(inputs, left);
      recordInput(inputs, right);
      if (left.missing && left.factName) missingFacts.add(left.factName);
      if (right.missing && right.factName) missingFacts.add(right.factName);

      if (!Array.isArray(right.value)) {
        return { op: expression.op, inputs, result: false, error: 'Right operand is not a list.' };
      }
      if (left.missing) {
        // Fail closed in both directions: an unknown value is not a member, and
        // is not confidently a non-member either.
        return { op: expression.op, inputs, result: false, error: 'Fact not provided.' };
      }
      const member = right.value.some((candidate) => looseEquals(candidate, left.value));
      return { op: expression.op, inputs, result: expression.op === 'in' ? member : !member };
    }

    default: {
      const left = resolveOperand(expression.left, facts);
      const right = resolveOperand(expression.right, facts);
      recordInput(inputs, left);
      recordInput(inputs, right);
      if (left.missing && left.factName) missingFacts.add(left.factName);
      if (right.missing && right.factName) missingFacts.add(right.factName);

      if (left.missing || right.missing) {
        return { op: expression.op, inputs, result: false, error: 'Fact not provided.' };
      }

      if (expression.op === 'eq') {
        return { op: 'eq', inputs, result: looseEquals(left.value, right.value) };
      }
      if (expression.op === 'ne') {
        return { op: 'ne', inputs, result: !looseEquals(left.value, right.value) };
      }

      const comparison = compareValues(left.value, right.value);
      if (comparison === null) {
        return { op: expression.op, inputs, result: false, error: 'Values are not comparable.' };
      }

      const result =
        expression.op === 'gt'
          ? comparison > 0
          : expression.op === 'gte'
            ? comparison >= 0
            : expression.op === 'lt'
              ? comparison < 0
              : comparison <= 0;

      return { op: expression.op, inputs, result };
    }
  }
}

/**
 * Collects every fact name an expression references.
 *
 * Used to check, before evaluation, that the caller has assembled everything a
 * product's rule set needs — so a missing fact surfaces as "we still need your
 * employment start date" rather than as an unexplained decline.
 */
export function collectFactNames(expression: Expression, into = new Set<string>()): Set<string> {
  const addOperand = (operand: Operand): void => {
    if ('fact' in operand) into.add(operand.fact);
  };

  switch (expression.op) {
    case 'and':
    case 'or':
      expression.operands.forEach((operand) => collectFactNames(operand, into));
      break;
    case 'not':
      collectFactNames(expression.operand, into);
      break;
    case 'exists':
      into.add(expression.fact);
      break;
    case 'matches':
      addOperand(expression.left);
      break;
    case 'between':
      addOperand(expression.value);
      addOperand(expression.min);
      addOperand(expression.max);
      break;
    case 'always':
      break;
    default:
      addOperand(expression.left);
      addOperand(expression.right);
  }

  return into;
}
