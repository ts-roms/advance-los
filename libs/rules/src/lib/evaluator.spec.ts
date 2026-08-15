import { describe, expect, it } from 'vitest';
import { collectFactNames, evaluate } from './evaluator';
import { RuleEvaluationError, validateExpression, type Expression } from './expression';

describe('comparison', () => {
  it('compares numbers exactly', () => {
    const rule: Expression = { op: 'lte', left: { fact: 'dti' }, right: { value: 0.4 } };
    expect(evaluate(rule, { dti: 0.35 }).passed).toBe(true);
    expect(evaluate(rule, { dti: 0.4 }).passed).toBe(true);
    expect(evaluate(rule, { dti: 0.45 }).passed).toBe(false);
  });

  it('does not let a float artefact pass a limit', () => {
    // The margin here is a ten-millionth. Compared as doubles after arithmetic
    // this can land on the wrong side of the limit; via Decimal it cannot.
    const rule: Expression = { op: 'lte', left: { fact: 'dti' }, right: { value: 0.4 } };
    expect(evaluate(rule, { dti: '0.4000001' }).passed).toBe(false);
  });

  it('compares decimal strings from the database against numeric limits', () => {
    // Amounts arrive from Decimal(20,4) columns as strings.
    const rule: Expression = {
      op: 'gte',
      left: { fact: 'monthlyIncome' },
      right: { value: 15000 },
    };
    expect(evaluate(rule, { monthlyIncome: '15000.0000' }).passed).toBe(true);
    expect(evaluate(rule, { monthlyIncome: '14999.9999' }).passed).toBe(false);
  });

  it('compares large amounts beyond double precision', () => {
    const rule: Expression = {
      op: 'gt',
      left: { fact: 'amount' },
      right: { value: '9007199254740992' },
    };
    expect(evaluate(rule, { amount: '9007199254740993' }).passed).toBe(true);
  });

  it('handles equality across string and numeric representations', () => {
    const rule: Expression = { op: 'eq', left: { fact: 'term' }, right: { value: 24 } };
    expect(evaluate(rule, { term: '24' }).passed).toBe(true);
  });

  it('compares booleans by identity only', () => {
    const rule: Expression = { op: 'eq', left: { fact: 'verified' }, right: { value: true } };
    expect(evaluate(rule, { verified: true }).passed).toBe(true);
    expect(evaluate(rule, { verified: false }).passed).toBe(false);
    // A truthy number must not satisfy a boolean equality.
    expect(evaluate(rule, { verified: 1 }).passed).toBe(false);
  });
});

describe('missing facts fail closed', () => {
  const rule: Expression = { op: 'gte', left: { fact: 'creditScore' }, right: { value: 650 } };

  it('evaluates to false when the fact is absent', () => {
    // The dangerous alternative is treating an unknown fact as satisfied, which
    // would let an incomplete application pass an eligibility rule.
    const result = evaluate(rule, {});
    expect(result.passed).toBe(false);
    expect(result.missingFacts).toEqual(['creditScore']);
  });

  it('evaluates to false when the fact is explicitly undefined', () => {
    expect(evaluate(rule, { creditScore: undefined }).passed).toBe(false);
  });

  it('reports the missing fact so the applicant can be told what is needed', () => {
    const compound: Expression = {
      op: 'and',
      operands: [rule, { op: 'gte', left: { fact: 'monthlyIncome' }, right: { value: 15000 } }],
    };
    const result = evaluate(compound, { creditScore: 700 });
    expect(result.missingFacts).toEqual(['monthlyIncome']);
  });

  it('does not treat a missing fact as a non-member either', () => {
    const membership: Expression = {
      op: 'nin',
      left: { fact: 'nationality' },
      right: { value: ['XX', 'YY'] },
    };
    expect(evaluate(membership, {}).passed).toBe(false);
  });
});

describe('boolean composition', () => {
  it('requires every operand of "and"', () => {
    const rule: Expression = {
      op: 'and',
      operands: [
        { op: 'gte', left: { fact: 'score' }, right: { value: 650 } },
        { op: 'lte', left: { fact: 'dti' }, right: { value: 0.4 } },
      ],
    };
    expect(evaluate(rule, { score: 700, dti: 0.3 }).passed).toBe(true);
    expect(evaluate(rule, { score: 600, dti: 0.3 }).passed).toBe(false);
  });

  it('evaluates every branch of "and" even after one fails', () => {
    // Short-circuiting would leave the trace incomplete, and the trace is what
    // gives a declined applicant all the reasons rather than only the first.
    const rule: Expression = {
      op: 'and',
      operands: [
        { op: 'gte', left: { fact: 'score' }, right: { value: 650 } },
        { op: 'lte', left: { fact: 'dti' }, right: { value: 0.4 } },
      ],
    };
    const result = evaluate(rule, { score: 600, dti: 0.9 });
    expect(result.passed).toBe(false);
    expect(result.trace.children).toHaveLength(2);
    expect(result.trace.children?.every((child) => child.result === false)).toBe(true);
  });

  it('accepts any operand of "or"', () => {
    const rule: Expression = {
      op: 'or',
      operands: [
        { op: 'eq', left: { fact: 'employment' }, right: { value: 'REGULAR' } },
        { op: 'gte', left: { fact: 'businessYears' }, right: { value: 2 } },
      ],
    };
    expect(evaluate(rule, { employment: 'REGULAR', businessYears: 0 }).passed).toBe(true);
    expect(evaluate(rule, { employment: 'CONTRACTUAL', businessYears: 3 }).passed).toBe(true);
    expect(evaluate(rule, { employment: 'CONTRACTUAL', businessYears: 1 }).passed).toBe(false);
  });

  it('negates', () => {
    const rule: Expression = {
      op: 'not',
      operand: { op: 'eq', left: { fact: 'fraudRisk' }, right: { value: 'HIGH' } },
    };
    expect(evaluate(rule, { fraudRisk: 'LOW' }).passed).toBe(true);
    expect(evaluate(rule, { fraudRisk: 'HIGH' }).passed).toBe(false);
  });
});

describe('between and membership', () => {
  it('treats "between" as inclusive at both ends', () => {
    // A product's minimum and maximum amounts are attainable values.
    const rule: Expression = {
      op: 'between',
      value: { fact: 'amount' },
      min: { value: 10000 },
      max: { value: 500000 },
    };
    expect(evaluate(rule, { amount: 10000 }).passed).toBe(true);
    expect(evaluate(rule, { amount: 500000 }).passed).toBe(true);
    expect(evaluate(rule, { amount: 9999.99 }).passed).toBe(false);
    expect(evaluate(rule, { amount: 500000.01 }).passed).toBe(false);
  });

  it('checks list membership', () => {
    const rule: Expression = {
      op: 'in',
      left: { fact: 'term' },
      right: { value: [12, 18, 24, 36] },
    };
    expect(evaluate(rule, { term: 24 }).passed).toBe(true);
    expect(evaluate(rule, { term: 30 }).passed).toBe(false);
  });

  it('checks list exclusion', () => {
    const rule: Expression = {
      op: 'nin',
      left: { fact: 'nationality' },
      right: { value: ['XX', 'YY'] },
    };
    expect(evaluate(rule, { nationality: 'PH' }).passed).toBe(true);
    expect(evaluate(rule, { nationality: 'XX' }).passed).toBe(false);
  });
});

describe('trace', () => {
  it('records the facts each node read', () => {
    const rule: Expression = { op: 'lte', left: { fact: 'dti' }, right: { value: 0.4 } };
    const result = evaluate(rule, { dti: 0.55 });
    expect(result.trace).toMatchObject({ op: 'lte', result: false, inputs: { dti: 0.55 } });
  });

  it('produces a trace that can be serialised for the decision record', () => {
    const rule: Expression = {
      op: 'and',
      operands: [
        { op: 'gte', left: { fact: 'score' }, right: { value: 650 } },
        { op: 'lte', left: { fact: 'dti' }, right: { value: 0.4 } },
      ],
    };
    const result = evaluate(rule, { score: 700, dti: 0.3 });
    // Must round-trip through JSON — it is stored in a jsonb column.
    expect(JSON.parse(JSON.stringify(result.trace))).toEqual(result.trace);
  });

  it('is deterministic for the same inputs, so a decision is reproducible', () => {
    const rule: Expression = {
      op: 'and',
      operands: [
        { op: 'gte', left: { fact: 'score' }, right: { value: 650 } },
        { op: 'between', value: { fact: 'amount' }, min: { value: 10000 }, max: { value: 500000 } },
      ],
    };
    const facts = { score: 700, amount: 250000 };
    expect(JSON.stringify(evaluate(rule, facts))).toBe(JSON.stringify(evaluate(rule, facts)));
  });
});

describe('safety', () => {
  it('rejects an expression nested past the depth limit', () => {
    let deep: Expression = { op: 'always', value: true };
    for (let i = 0; i < 40; i += 1) {
      deep = { op: 'not', operand: deep };
    }
    expect(() => evaluate(deep, {})).toThrow(RuleEvaluationError);
  });

  it('has no operator capable of executing code', () => {
    // Rules are authored by policy staff through the admin portal. If the
    // language could execute code, editing a lending rule would be RCE.
    const engineSource = String(evaluate);
    expect(engineSource).not.toContain('eval(');
    expect(engineSource).not.toContain('Function(');
  });
});

describe('validateExpression', () => {
  it('accepts a well-formed expression', () => {
    expect(
      validateExpression({ op: 'gte', left: { fact: 'score' }, right: { value: 650 } }),
    ).toEqual([]);
  });

  it('rejects an unknown operator', () => {
    expect(validateExpression({ op: 'exec' })).toContain('Unknown operator "exec".');
  });

  it('rejects an operand that is both fact and value', () => {
    const errors = validateExpression({
      op: 'eq',
      left: { fact: 'a', value: 1 },
      right: { value: 1 },
    });
    expect(errors.some((error) => error.includes('exactly one'))).toBe(true);
  });

  it('rejects an invalid regular expression at save time', () => {
    const errors = validateExpression({ op: 'matches', left: { fact: 'x' }, pattern: '([' });
    expect(errors.some((error) => error.includes('not a valid regular expression'))).toBe(true);
  });

  it('rejects an empty "and"', () => {
    expect(validateExpression({ op: 'and', operands: [] }).length).toBeGreaterThan(0);
  });
});

describe('collectFactNames', () => {
  it('lists every fact an expression needs', () => {
    const rule: Expression = {
      op: 'and',
      operands: [
        { op: 'gte', left: { fact: 'creditScore' }, right: { value: 650 } },
        { op: 'between', value: { fact: 'amount' }, min: { fact: 'minAmount' }, max: { value: 1 } },
        { op: 'exists', fact: 'employmentStartDate' },
      ],
    };
    expect([...collectFactNames(rule)].sort()).toEqual([
      'amount',
      'creditScore',
      'employmentStartDate',
      'minAmount',
    ]);
  });
});
