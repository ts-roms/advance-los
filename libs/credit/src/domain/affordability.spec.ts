import { describe, expect, it } from 'vitest';
import { Money } from '@los/shared';
import { AffordabilityError, assessAffordability, type AffordabilityInput } from './affordability';
import { decide, type EligibilityRule } from './decision';

const PHP = 'PHP' as const;

function baseInput(overrides: Partial<AffordabilityInput> = {}): AffordabilityInput {
  return {
    currency: PHP,
    incomes: [
      {
        type: 'BASIC_SALARY',
        frequency: 'MONTHLY',
        grossAmount: '35000.00',
        deductionsAmount: '1500.00',
        isVerified: true,
      },
    ],
    liabilities: [{ type: 'CREDIT_CARD', monthlyPayment: '2500.00', isIncludedInDti: true }],
    proposedInstalment: Money.of('5501.67', PHP),
    maxDebtToIncomeRatio: '0.500000',
    ...overrides,
  };
}

describe('income recognition', () => {
  it('counts basic salary in full', () => {
    const result = assessAffordability(baseInput());
    expect(result.recognisedMonthlyIncome.toString()).toBe('35000.0000');
  });

  it('haircuts commission to half and excludes bonuses entirely', () => {
    const result = assessAffordability(
      baseInput({
        incomes: [
          { type: 'BASIC_SALARY', frequency: 'MONTHLY', grossAmount: '30000', deductionsAmount: '0', isVerified: true },
          { type: 'COMMISSION', frequency: 'MONTHLY', grossAmount: '10000', deductionsAmount: '0', isVerified: true },
          { type: 'BONUS', frequency: 'MONTHLY', grossAmount: '50000', deductionsAmount: '0', isVerified: true },
        ],
      }),
    );
    // 30,000 + 10,000×0.5 + 50,000×0 = 35,000. A bonus inflating affordability
    // is exactly how a borrower ends up with an instalment they cannot pay in
    // an ordinary month.
    expect(result.recognisedMonthlyIncome.toString()).toBe('35000.0000');
    expect(result.grossMonthlyIncome.toString()).toBe('90000.0000');
  });

  it('normalises non-monthly frequencies', () => {
    const result = assessAffordability(
      baseInput({
        incomes: [
          { type: 'BASIC_SALARY', frequency: 'SEMI_MONTHLY', grossAmount: '17500', deductionsAmount: '750', isVerified: true },
        ],
      }),
    );
    // Twice a month.
    expect(result.recognisedMonthlyIncome.toString()).toBe('35000.0000');
    expect(result.statutoryDeductions.toString()).toBe('1500.0000');
  });

  it('excludes unverified income by default', () => {
    // An amount the customer typed and nobody corroborated is a claim, not
    // income.
    const result = assessAffordability(
      baseInput({
        incomes: [
          { type: 'BASIC_SALARY', frequency: 'MONTHLY', grossAmount: '35000', deductionsAmount: '0', isVerified: true },
          { type: 'RENTAL_INCOME', frequency: 'MONTHLY', grossAmount: '20000', deductionsAmount: '0', isVerified: false },
        ],
      }),
    );
    expect(result.recognisedMonthlyIncome.toString()).toBe('35000.0000');
    expect(result.incomeBreakdown.find((line) => line.type === 'RENTAL_INCOME')?.included).toBe(false);
  });

  it('refuses to assess with no income at all', () => {
    expect(() => assessAffordability(baseInput({ incomes: [] }))).toThrow(AffordabilityError);
  });

  it('refuses to assess when nothing is verified', () => {
    expect(() =>
      assessAffordability(
        baseInput({
          incomes: [
            { type: 'BASIC_SALARY', frequency: 'MONTHLY', grossAmount: '35000', deductionsAmount: '0', isVerified: false },
          ],
        }),
      ),
    ).toThrow(/verified/i);
  });
});

describe('obligations and DTI', () => {
  it('computes the brief’s pipeline end to end', () => {
    const result = assessAffordability(baseInput());
    // 35,000 recognised − 1,500 deductions = 33,500 net.
    expect(result.netMonthlyIncome.toString()).toBe('33500.0000');
    // 2,500 existing + 5,501.67 proposed = 8,001.67 total.
    expect(result.totalMonthlyObligations.toString()).toBe('8001.6700');
    // 33,500 − 8,001.67 = 25,498.33 disposable.
    expect(result.disposableIncome.toString()).toBe('25498.3300');
    // 8,001.67 / 35,000 = 0.228619...
    expect(result.debtToIncomeRatio).toBe('0.228619');
    expect(result.withinDtiLimit).toBe(true);
  });

  it('computes DTI against recognised income, not gross', () => {
    const result = assessAffordability(
      baseInput({
        incomes: [
          { type: 'COMMISSION', frequency: 'MONTHLY', grossAmount: '70000', deductionsAmount: '0', isVerified: true },
        ],
      }),
    );
    // Recognised is 35,000 (half of 70,000); DTI must use that, or the haircut
    // achieves nothing.
    expect(result.debtToIncomeRatio).toBe('0.228619');
  });

  it('flags a breach of the limit', () => {
    const result = assessAffordability(
      baseInput({ proposedInstalment: Money.of('16000', PHP) }),
    );
    // (2,500 + 16,000) / 35,000 = 0.528... > 0.50
    expect(result.withinDtiLimit).toBe(false);
  });

  it('ignores liabilities excluded from DTI', () => {
    const result = assessAffordability(
      baseInput({
        liabilities: [
          { type: 'CREDIT_CARD', monthlyPayment: '2500', isIncludedInDti: true },
          // e.g. a loan being refinanced by this very application.
          { type: 'PERSONAL_LOAN', monthlyPayment: '9000', isIncludedInDti: false },
        ],
      }),
    );
    expect(result.existingMonthlyObligations.toString()).toBe('2500.0000');
  });

  it('offers the affordable instalment when the request fails', () => {
    const result = assessAffordability(
      baseInput({ proposedInstalment: Money.of('16000', PHP) }),
    );
    // 0.5 × 35,000 − 2,500 = 15,000: the counter-offer basis.
    expect(result.maxAffordableInstalment.toString()).toBe('15000.0000');
  });

  it('clamps headroom at zero for a customer already over the limit', () => {
    const result = assessAffordability(
      baseInput({
        liabilities: [{ type: 'CREDIT_CARD', monthlyPayment: '20000', isIncludedInDti: true }],
      }),
    );
    expect(result.maxAffordableInstalment.isZero()).toBe(true);
  });
});

describe('decision resolution', () => {
  const RULES: EligibilityRule[] = [
    { code: 'MIN_INCOME', name: 'Minimum income', effect: 'DECLINE', priority: 30, failureMessage: 'Income too low.', expression: { op: 'gte', left: { fact: 'recognisedMonthlyIncome' }, right: { value: 15000 } } },
    { code: 'MAX_DTI', name: 'DTI limit', effect: 'DECLINE', priority: 40, failureMessage: 'Obligations too high.', expression: { op: 'lte', left: { fact: 'debtToIncomeRatio' }, right: { value: 0.5 } } },
    { code: 'TENURE', name: 'Employment tenure', effect: 'REFER', priority: 50, failureMessage: 'Short tenure.', expression: { op: 'gte', left: { fact: 'employmentMonths' }, right: { value: 6 } } },
    { code: 'TITLE_OK', name: 'Title verified', effect: 'CONDITION', priority: 70, failureMessage: 'Title must be verified.', expression: { op: 'eq', left: { fact: 'titleVerified' }, right: { value: true } } },
  ];

  const PASSING = { recognisedMonthlyIncome: 35000, debtToIncomeRatio: 0.23, employmentMonths: 24, titleVerified: true };

  it('approves when everything passes', () => {
    const result = decide(RULES, PASSING);
    expect(result.outcome).toBe('APPROVE');
    expect(result.reasonCode).toBeNull();
  });

  it('declines on a failed decline rule regardless of later failures', () => {
    const result = decide(RULES, { ...PASSING, recognisedMonthlyIncome: 10000, employmentMonths: 2 });
    expect(result.outcome).toBe('DECLINE');
    expect(result.reasonCode).toBe('MIN_INCOME');
  });

  it('refers when only a refer rule fails', () => {
    const result = decide(RULES, { ...PASSING, employmentMonths: 3 });
    expect(result.outcome).toBe('REFER');
    expect(result.reasonCode).toBe('TENURE');
  });

  it('conditionally approves when only a condition fails, and lists it', () => {
    const result = decide(RULES, { ...PASSING, titleVerified: false });
    expect(result.outcome).toBe('CONDITIONAL_APPROVAL');
    expect(result.conditionCodes).toEqual(['TITLE_OK']);
  });

  it('evaluates every rule even after a decline is certain', () => {
    // The record must carry all the reasons, not the first one.
    const result = decide(RULES, { recognisedMonthlyIncome: 10000, debtToIncomeRatio: 0.9, employmentMonths: 2, titleVerified: false });
    expect(result.rulesEvaluated).toHaveLength(4);
    expect(result.rulesEvaluated.filter((rule) => !rule.passed)).toHaveLength(4);
  });

  it('fails closed on a missing fact and says which fact', () => {
    const result = decide(RULES, { ...PASSING, employmentMonths: undefined as never });
    expect(result.outcome).toBe('REFER');
    expect(result.rulesEvaluated.find((rule) => rule.code === 'TENURE')?.missingFacts).toEqual([
      'employmentMonths',
    ]);
  });

  it('is deterministic and JSON-serialisable, as the record requires', () => {
    const first = decide(RULES, PASSING);
    const second = decide(RULES, PASSING);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
  });
});
