import { describe, expect, it } from 'vitest';
import { Money } from '@los/shared';
import { QuoteError, quote, resolveAnnualRate, validateQuoteRequest, type QuoteProductTerms } from './quote';
import { calculateFee, summariseFees, type FeeDefinition } from './fees';

const PHP = 'PHP' as const;
const QUOTED_AT = new Date('2026-09-01T00:00:00Z');

const PERSONAL_LOAN: QuoteProductTerms = {
  currency: PHP,
  minAmount: '20000.0000',
  maxAmount: '1000000.0000',
  amountStep: '1000.0000',
  minTermMonths: 6,
  maxTermMonths: 36,
  allowedTermMonths: [6, 12, 18, 24, 36],
  interestMethod: 'REDUCING_BALANCE',
  repaymentFrequency: 'MONTHLY',
  baseAnnualRate: '0.240000',
  riskPricingAdjustments: { A: 0, B: 0.02, C: 0.05 },
  firstPaymentOffsetDays: 30,
  fees: [
    {
      id: 'processing',
      type: 'PROCESSING',
      name: 'Processing fee',
      calculation: 'PERCENTAGE_OF_PRINCIPAL',
      timing: 'DEDUCTED_FROM_PROCEEDS',
      rate: '0.030000',
      minAmount: '1000.0000',
      maxAmount: '15000.0000',
    },
    {
      id: 'ci',
      type: 'CREDIT_INVESTIGATION',
      name: 'Credit investigation',
      calculation: 'FIXED',
      timing: 'DEDUCTED_FROM_PROCEEDS',
      amount: '500.0000',
    },
    {
      id: 'late',
      type: 'LATE_PAYMENT',
      name: 'Late payment charge',
      calculation: 'PERCENTAGE_OF_INSTALMENT',
      timing: 'ON_EVENT',
      rate: '0.030000',
    },
  ],
};

describe('validateQuoteRequest', () => {
  it('accepts a request within bounds', () => {
    const result = validateQuoteRequest(PERSONAL_LOAN, {
      amount: Money.of('100000', PHP),
      termMonths: 24,
    });
    expect(result.valid).toBe(true);
  });

  it('rejects an amount below the minimum', () => {
    const result = validateQuoteRequest(PERSONAL_LOAN, {
      amount: Money.of('19000', PHP),
      termMonths: 24,
    });
    expect(result.errors.map((error) => error.code)).toContain('AMOUNT_OUT_OF_RANGE');
  });

  it('rejects an amount off the configured step', () => {
    const result = validateQuoteRequest(PERSONAL_LOAN, {
      amount: Money.of('100500', PHP),
      termMonths: 24,
    });
    expect(result.errors.map((error) => error.code)).toContain('AMOUNT_NOT_ON_STEP');
  });

  it('rejects a term not on the allowed list even when inside the range', () => {
    // 30 months sits between the 6 and 36 bounds but is not offered.
    const result = validateQuoteRequest(PERSONAL_LOAN, {
      amount: Money.of('100000', PHP),
      termMonths: 30,
    });
    expect(result.errors.map((error) => error.code)).toContain('TERM_NOT_ALLOWED');
  });

  it('falls back to the range when no explicit term list is configured', () => {
    const openTerms = { ...PERSONAL_LOAN, allowedTermMonths: [] };
    expect(validateQuoteRequest(openTerms, { amount: Money.of('100000', PHP), termMonths: 30 }).valid).toBe(true);
    expect(validateQuoteRequest(openTerms, { amount: Money.of('100000', PHP), termMonths: 48 }).valid).toBe(false);
  });
});

describe('resolveAnnualRate', () => {
  it('returns the base rate when no grade is known', () => {
    expect(resolveAnnualRate(PERSONAL_LOAN)).toBe('0.240000');
  });

  it('applies the risk-based adjustment', () => {
    expect(resolveAnnualRate(PERSONAL_LOAN, 'C')).toBe('0.290000');
  });

  it('ignores an unknown grade rather than pricing it arbitrarily', () => {
    expect(resolveAnnualRate(PERSONAL_LOAN, 'Z')).toBe('0.240000');
  });
});

describe('quote', () => {
  const result = quote(PERSONAL_LOAN, {
    amount: Money.of('100000', PHP),
    termMonths: 24,
    quotedAt: QUOTED_AT,
  });

  it('produces a schedule of the requested length', () => {
    expect(result.schedule.entries).toHaveLength(24);
  });

  it('states net proceeds separately from the approved amount', () => {
    // 3% of 100,000 = 3,000 processing, plus 500 credit investigation.
    // The borrower is approved for 100,000 and receives 96,500 — a difference
    // that must be stated rather than discovered.
    expect(result.feeSummary.deductedFromProceeds.toString()).toBe('3500.0000');
    expect(result.netProceeds.toString()).toBe('96500.0000');
    expect(result.amount.toString()).toBe('100000.0000');
  });

  it('excludes event-triggered fees from origination totals', () => {
    // A late payment charge has not been incurred at quotation.
    expect(result.feeSummary.fees.find((fee) => fee.id === 'late')?.timing).toBe('ON_EVENT');
    expect(result.feeSummary.totalAtOrigination.toString()).toBe('3500.0000');
  });

  it('reports an effective rate above the nominal rate because of fees', () => {
    // The true cost of borrowing includes the fees taken before the money
    // arrives — which is exactly what a disclosure statement must reflect.
    expect(Number(result.effectiveAnnualRate)).toBeGreaterThan(Number(result.annualRate));
  });

  it('sets the first due date from the product offset', () => {
    expect(result.firstDueDate.toISOString().slice(0, 10)).toBe('2026-10-01');
  });

  it('closes the schedule exactly', () => {
    expect(result.schedule.entries[23]?.closingBalance.isZero()).toBe(true);
  });

  it('is reproducible for identical inputs', () => {
    const again = quote(PERSONAL_LOAN, {
      amount: Money.of('100000', PHP),
      termMonths: 24,
      quotedAt: QUOTED_AT,
    });
    expect(again.instalment.equals(result.instalment)).toBe(true);
    expect(again.effectiveAnnualRate).toBe(result.effectiveAnnualRate);
  });

  it('prices a riskier grade higher', () => {
    const riskier = quote(PERSONAL_LOAN, {
      amount: Money.of('100000', PHP),
      termMonths: 24,
      riskGrade: 'C',
      quotedAt: QUOTED_AT,
    });
    expect(riskier.instalment.greaterThan(result.instalment)).toBe(true);
  });

  it('rejects an invalid request rather than quoting nonsense', () => {
    expect(() =>
      quote(PERSONAL_LOAN, { amount: Money.of('5000', PHP), termMonths: 24, quotedAt: QUOTED_AT }),
    ).toThrow(QuoteError);
  });
});

describe('quote — capitalised fees', () => {
  it('finances a capitalised fee, so the borrower repays it with interest', () => {
    const withInsurance: QuoteProductTerms = {
      ...PERSONAL_LOAN,
      fees: [
        {
          id: 'insurance',
          type: 'INSURANCE',
          name: 'Credit life insurance',
          calculation: 'PERCENTAGE_OF_PRINCIPAL',
          timing: 'CAPITALISED',
          rate: '0.020000',
        },
      ],
    };

    const result = quote(withInsurance, {
      amount: Money.of('100000', PHP),
      termMonths: 24,
      quotedAt: QUOTED_AT,
    });

    // 2,000 capitalised, so the schedule is built on 102,000.
    expect(result.feeSummary.capitalised.toString()).toBe('2000.0000');
    expect(result.schedule.principal.toString()).toBe('102000.0000');
    // Nothing is deducted, so proceeds equal the requested amount.
    expect(result.netProceeds.toString()).toBe('100000.0000');
  });
});

describe('calculateFee', () => {
  const basis = { principal: Money.of('100000', PHP) };

  it('applies a floor to a percentage fee', () => {
    const fee: FeeDefinition = {
      id: 'f', type: 'PROCESSING', name: 'Processing', calculation: 'PERCENTAGE_OF_PRINCIPAL',
      timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.001', minAmount: '1000.0000',
    };
    // 0.1% of 100,000 is 100, below the 1,000 floor.
    expect(calculateFee(fee, basis).toString()).toBe('1000.0000');
  });

  it('applies a cap to a percentage fee', () => {
    const fee: FeeDefinition = {
      id: 'f', type: 'PROCESSING', name: 'Processing', calculation: 'PERCENTAGE_OF_PRINCIPAL',
      timing: 'DEDUCTED_FROM_PROCEEDS', rate: '0.5', maxAmount: '15000.0000',
    };
    expect(calculateFee(fee, basis).toString()).toBe('15000.0000');
  });

  it('resolves a tiered fee by band', () => {
    const fee: FeeDefinition = {
      id: 'f', type: 'SERVICE', name: 'Service', calculation: 'TIERED',
      timing: 'DEDUCTED_FROM_PROCEEDS',
      tiers: [{ upTo: 50000, amount: 500 }, { upTo: 200000, amount: 1500 }, { upTo: null, amount: 3000 }],
    };
    expect(calculateFee(fee, { principal: Money.of('40000', PHP) }).toString()).toBe('500.0000');
    expect(calculateFee(fee, { principal: Money.of('100000', PHP) }).toString()).toBe('1500.0000');
    expect(calculateFee(fee, { principal: Money.of('900000', PHP) }).toString()).toBe('3000.0000');
  });

  it('treats a band boundary as inclusive', () => {
    const fee: FeeDefinition = {
      id: 'f', type: 'SERVICE', name: 'Service', calculation: 'TIERED',
      timing: 'DEDUCTED_FROM_PROCEEDS',
      tiers: [{ upTo: 50000, amount: 500 }, { upTo: null, amount: 3000 }],
    };
    expect(calculateFee(fee, { principal: Money.of('50000', PHP) }).toString()).toBe('500.0000');
  });

  it('charges nothing for a collateral fee when there is no collateral', () => {
    // The same product version is quoted before collateral has been captured.
    const fee: FeeDefinition = {
      id: 'f', type: 'INSURANCE', name: 'Fire insurance',
      calculation: 'PERCENTAGE_OF_COLLATERAL_VALUE', timing: 'AMORTISED', rate: '0.0015',
    };
    expect(calculateFee(fee, basis).isZero()).toBe(true);
  });
});

describe('summariseFees', () => {
  it('excludes optional fees unless asked for', () => {
    const definitions: FeeDefinition[] = [
      { id: 'a', type: 'PROCESSING', name: 'Processing', calculation: 'FIXED', timing: 'DEDUCTED_FROM_PROCEEDS', amount: '1000.0000' },
      { id: 'b', type: 'INSURANCE', name: 'Optional cover', calculation: 'FIXED', timing: 'CAPITALISED', amount: '2000.0000', isOptional: true },
    ];
    const basis = { principal: Money.of('100000', PHP) };

    expect(summariseFees(definitions, basis).fees).toHaveLength(1);
    expect(summariseFees(definitions, basis, { includeOptional: true }).fees).toHaveLength(2);
  });
});
