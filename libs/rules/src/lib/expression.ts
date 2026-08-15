/**
 * The rule expression language.
 *
 * Business rules are data, not code. An eligibility rule lives in
 * `product_eligibility_rule.expression` as JSON, is evaluated by this engine,
 * and the full evaluation trace is written to `decision_record.rulesEvaluated`.
 *
 * Three properties are non-negotiable and shape everything below:
 *
 * 1. **No code execution.** Rules are edited by credit policy staff through the
 *    admin portal. If the language could execute arbitrary code — `eval`, `new
 *    Function`, a JS expression string — then editing a lending rule would be
 *    remote code execution against the origination service. The language is a
 *    closed AST with a fixed operator set for exactly this reason.
 *
 * 2. **Exact arithmetic.** Comparisons that decide whether an applicant clears a
 *    DTI limit run through Decimal, never floats.
 *
 * 3. **A complete trace.** Evaluation returns not just a boolean but every node
 *    visited, the facts it read, and what it concluded. A decision that cannot
 *    be explained cannot be defended to a regulator, and reconstructing it from
 *    the rule text after the fact is not the same thing as recording it.
 */

/** A reference to a named fact, or a literal. */
export type Operand =
  | { fact: string }
  | { value: string | number | boolean | null | readonly (string | number)[] };

export type ComparisonOperator = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte';
export type MembershipOperator = 'in' | 'nin';

export type Expression =
  | { op: 'and'; operands: readonly Expression[] }
  | { op: 'or'; operands: readonly Expression[] }
  | { op: 'not'; operand: Expression }
  | { op: ComparisonOperator; left: Operand; right: Operand }
  | { op: MembershipOperator; left: Operand; right: Operand }
  | { op: 'between'; value: Operand; min: Operand; max: Operand }
  | { op: 'exists'; fact: string }
  | { op: 'matches'; left: Operand; pattern: string }
  | { op: 'always'; value: boolean };

export type FactValue = string | number | boolean | null | undefined | readonly (string | number)[];

/** The facts an expression is evaluated against. Flat, dotted keys. */
export type Facts = Readonly<Record<string, FactValue>>;

/** One node's contribution to the outcome. */
export interface EvaluationStep {
  op: string;
  /** Facts this node read, with the values it saw. */
  inputs: Record<string, FactValue>;
  result: boolean;
  /** Present when the node could not be evaluated. */
  error?: string;
  children?: EvaluationStep[];
}

export interface EvaluationResult {
  passed: boolean;
  trace: EvaluationStep;
  /** Facts referenced anywhere in the expression but absent from `facts`. */
  missingFacts: string[];
}

export class RuleEvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuleEvaluationError';
  }
}

/**
 * Guards against a pathological or hand-crafted expression exhausting the stack.
 *
 * Rules come from the database and are edited by humans; a deeply nested
 * expression should be rejected rather than taking down the process.
 */
export const MAX_EXPRESSION_DEPTH = 32;

const COMPARISON_OPERATORS = new Set(['eq', 'ne', 'gt', 'gte', 'lt', 'lte']);

/**
 * Validates an expression's shape.
 *
 * Run when a rule is *saved*, so a malformed rule is rejected in the admin
 * portal rather than at the moment a customer's application is being assessed.
 */
export function validateExpression(expression: unknown, depth = 0): string[] {
  const errors: string[] = [];

  if (depth > MAX_EXPRESSION_DEPTH) {
    return [`Expression nests deeper than the limit of ${MAX_EXPRESSION_DEPTH}.`];
  }
  if (typeof expression !== 'object' || expression === null) {
    return ['Expression must be an object.'];
  }

  const node = expression as { op?: unknown; [key: string]: unknown };
  if (typeof node.op !== 'string') {
    return ['Expression must have a string "op".'];
  }

  switch (node.op) {
    case 'and':
    case 'or': {
      if (!Array.isArray(node['operands']) || node['operands'].length === 0) {
        errors.push(`"${node.op}" requires a non-empty "operands" array.`);
        break;
      }
      for (const operand of node['operands']) {
        errors.push(...validateExpression(operand, depth + 1));
      }
      break;
    }
    case 'not':
      errors.push(...validateExpression(node['operand'], depth + 1));
      break;
    case 'eq':
    case 'ne':
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
    case 'in':
    case 'nin':
      errors.push(...validateOperand(node['left'], 'left'));
      errors.push(...validateOperand(node['right'], 'right'));
      break;
    case 'between':
      errors.push(...validateOperand(node['value'], 'value'));
      errors.push(...validateOperand(node['min'], 'min'));
      errors.push(...validateOperand(node['max'], 'max'));
      break;
    case 'exists':
      if (typeof node['fact'] !== 'string') errors.push('"exists" requires a string "fact".');
      break;
    case 'matches':
      errors.push(...validateOperand(node['left'], 'left'));
      if (typeof node['pattern'] !== 'string') {
        errors.push('"matches" requires a string "pattern".');
      } else {
        try {
          // Compiled here so an invalid pattern is caught at save time.
          new RegExp(node['pattern']);
        } catch {
          errors.push(`"matches" pattern is not a valid regular expression: ${node['pattern']}`);
        }
      }
      break;
    case 'always':
      if (typeof node['value'] !== 'boolean') errors.push('"always" requires a boolean "value".');
      break;
    default:
      errors.push(`Unknown operator "${String(node.op)}".`);
  }

  return errors;
}

function validateOperand(operand: unknown, label: string): string[] {
  if (typeof operand !== 'object' || operand === null) {
    return [`"${label}" must be a { fact } or { value } operand.`];
  }
  const candidate = operand as Record<string, unknown>;
  const hasFact = 'fact' in candidate;
  const hasValue = 'value' in candidate;
  if (hasFact === hasValue) {
    return [`"${label}" must have exactly one of "fact" or "value".`];
  }
  if (hasFact && typeof candidate['fact'] !== 'string') {
    return [`"${label}.fact" must be a string.`];
  }
  return [];
}

export function isComparisonOperator(op: string): op is ComparisonOperator {
  return COMPARISON_OPERATORS.has(op);
}
