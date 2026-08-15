import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { Money, RoundingMode, sumMoney } from '@los/shared';
import { addPeriod, buildSchedule, verifyScheduleIntegrity } from './amortization';
import {
  annuityInstalment,
  effectiveAnnualRate,
  flatInstalment,
  periodicRate,
} from './interest';

const PHP = 'PHP' as const;

describe('periodicRate', () => {
  it('divides a nominal annual rate by the number of periods', () => {
    // 18% p.a. with monthly rests is 1.5% per month — what a disclosure
    // statement must show, and what a borrower checking the arithmetic expects.
    expect(periodicRate(0.18, 'MONTHLY').toString()).toBe('0.015');
    expect(periodicRate(0.18, 'QUARTERLY').toString()).toBe('0.045');
  });
});

describe('annuityInstalment', () => {
  it('matches the textbook annuity value', () => {
    // 100,000 at 1% per period over 12 periods. Standard result: 8,884.879...
    const instalment = annuityInstalment(100000, new Decimal('0.01'), 12);
    expect(instalment.toDecimalPlaces(2).toString()).toBe('8884.88');
  });

  it('handles a zero-rate product by simple division', () => {
    // 0% is a real product — hardship restructures and promotional offers.
    // The annuity formula divides by zero here, so it must be special-cased.
    expect(annuityInstalment(120000, 0, 12).toString()).toBe('10000');
  });

  it('rejects a negative rate', () => {
    expect(() => annuityInstalment(100000, new Decimal('-0.01'), 12)).toThrow();
  });

  it('rejects a zero term', () => {
    expect(() => annuityInstalment(100000, new Decimal('0.01'), 0)).toThrow();
  });
});

describe('buildSchedule — reducing balance', () => {
  const schedule = buildSchedule({
    principal: Money.of('100000', PHP),
    annualRate: '0.12',
    periods: 12,
    frequency: 'MONTHLY',
    method: 'REDUCING_BALANCE',
    firstDueDate: new Date('2026-09-15T00:00:00Z'),
  });

  it('produces one entry per period', () => {
    expect(schedule.entries).toHaveLength(12);
  });

  it('closes at exactly zero', () => {
    // The invariant this whole module exists to protect.
    expect(schedule.entries[11]?.closingBalance.toString()).toBe('0.0000');
  });

  it('has principal components summing to exactly the principal', () => {
    const principalSum = sumMoney(
      schedule.entries.map((entry) => entry.principal),
      PHP,
    );
    expect(principalSum.equals(Money.of('100000', PHP))).toBe(true);
  });

  it('satisfies every structural invariant', () => {
    expect(verifyScheduleIntegrity(schedule)).toEqual([]);
  });

  it('charges first-period interest on the full principal', () => {
    // 100,000 x 1% = 1,000.00
    expect(schedule.entries[0]?.interest.toString()).toBe('1000.0000');
  });

  it('shifts the split from interest toward principal over the term', () => {
    const first = schedule.entries[0];
    const last = schedule.entries[11];
    expect(first?.interest.greaterThan(last?.interest as Money)).toBe(true);
    expect(last?.principal.greaterThan(first?.principal as Money)).toBe(true);
  });

  it('reports total repayable as principal plus total interest', () => {
    expect(
      schedule.totalRepayable.equals(schedule.principal.plus(schedule.totalInterest)),
    ).toBe(true);
  });
});

describe('buildSchedule — rounding residue', () => {
  it('closes exactly on a principal that does not divide evenly', () => {
    // 100,000.01 over 7 periods at 13.7% is deliberately awkward: no amount here
    // divides cleanly, so per-period rounding leaves a residue that must be
    // absorbed rather than left in the closing balance.
    const schedule = buildSchedule({
      principal: Money.of('100000.01', PHP),
      annualRate: '0.137',
      periods: 7,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
    });

    expect(verifyScheduleIntegrity(schedule)).toEqual([]);
    expect(schedule.entries[6]?.closingBalance.isZero()).toBe(true);
  });

  it('absorbs the residue in the final instalment, where it is visible', () => {
    const schedule = buildSchedule({
      principal: Money.of('100000.01', PHP),
      annualRate: '0.137',
      periods: 7,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
    });
    // The final instalment differs from the level instalment by the residue.
    expect(schedule.finalInstalment.equals(schedule.levelInstalment)).toBe(false);
    // But only slightly — a large gap would mean a pricing bug, not rounding.
    const difference = schedule.finalInstalment.minus(schedule.levelInstalment).abs();
    expect(difference.lessThan(Money.of('1', PHP))).toBe(true);
  });

  it('closes exactly over a 360-month housing loan', () => {
    // The realistic worst case for accumulated drift: 360 roundings.
    const schedule = buildSchedule({
      principal: Money.of('4750000.33', PHP),
      annualRate: '0.0725',
      periods: 360,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-10-01T00:00:00Z'),
    });

    expect(schedule.entries).toHaveLength(360);
    expect(verifyScheduleIntegrity(schedule)).toEqual([]);
    expect(schedule.entries[359]?.closingBalance.toString()).toBe('0.0000');
  });
});

describe('buildSchedule — flat rate', () => {
  const schedule = buildSchedule({
    principal: Money.of('80000', PHP),
    annualRate: '0.12',
    periods: 24,
    frequency: 'MONTHLY',
    method: 'FLAT',
    firstDueDate: new Date('2026-09-15T00:00:00Z'),
  });

  it('charges the same interest in every period', () => {
    const amounts = new Set(schedule.entries.map((entry) => entry.interest.toString()));
    // Allocation may differ by one centavo to preserve the total exactly.
    expect(amounts.size).toBeLessThanOrEqual(2);
  });

  it('computes total interest on the original principal for the whole term', () => {
    // 80,000 x 12% x 2 years = 19,200
    expect(schedule.totalInterest.toString()).toBe('19200.0000');
  });

  it('closes at exactly zero', () => {
    expect(verifyScheduleIntegrity(schedule)).toEqual([]);
  });

  it('costs materially more than the same nominal reducing-balance rate', () => {
    // The comparison borrowers most often get wrong, and the reason a
    // disclosure statement must show an effective rate.
    const reducing = buildSchedule({
      principal: Money.of('80000', PHP),
      annualRate: '0.12',
      periods: 24,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
    });
    expect(schedule.totalInterest.greaterThan(reducing.totalInterest)).toBe(true);
  });
});

describe('buildSchedule — zero interest', () => {
  it('splits the principal evenly and charges nothing', () => {
    const schedule = buildSchedule({
      principal: Money.of('120000', PHP),
      annualRate: '0',
      periods: 12,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
    });

    expect(schedule.totalInterest.isZero()).toBe(true);
    expect(schedule.entries[0]?.instalment.toString()).toBe('10000.0000');
    expect(verifyScheduleIntegrity(schedule)).toEqual([]);
  });
});

describe('buildSchedule — edge cases', () => {
  it('handles a single-period loan', () => {
    const schedule = buildSchedule({
      principal: Money.of('50000', PHP),
      annualRate: '0.18',
      periods: 1,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
    });
    expect(schedule.entries).toHaveLength(1);
    expect(schedule.entries[0]?.interest.toString()).toBe('750.0000');
    expect(verifyScheduleIntegrity(schedule)).toEqual([]);
  });

  it('rejects a zero or negative principal', () => {
    const base = {
      annualRate: '0.18',
      periods: 12,
      frequency: 'MONTHLY' as const,
      method: 'REDUCING_BALANCE' as const,
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
    };
    expect(() => buildSchedule({ ...base, principal: Money.zero(PHP) })).toThrow();
    expect(() => buildSchedule({ ...base, principal: Money.of('-1000', PHP) })).toThrow();
  });

  it('rejects a term of zero periods', () => {
    expect(() =>
      buildSchedule({
        principal: Money.of('50000', PHP),
        annualRate: '0.18',
        periods: 0,
        frequency: 'MONTHLY',
        method: 'REDUCING_BALANCE',
        firstDueDate: new Date('2026-09-15T00:00:00Z'),
      }),
    ).toThrow();
  });

  it('still closes exactly at a punitive rate', () => {
    // 500% p.a. is far outside any lawful consumer product, but the annuity
    // formula remains well defined and the schedule must still close. This
    // pins that extreme rates are a policy problem, not an arithmetic one.
    const schedule = buildSchedule({
      principal: Money.of('100000', PHP),
      annualRate: '5',
      periods: 360,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
      rounding: RoundingMode.DOWN,
    });
    expect(verifyScheduleIntegrity(schedule)).toEqual([]);
  });

  it('never lets a balance grow between periods, at any rate', () => {
    // The property the negative-amortisation guard protects. All three current
    // instalment formulas cover their own interest by construction, so the
    // guard itself is unreachable from here — what is worth pinning is the
    // property, which would break the moment a new interest method got the
    // instalment wrong.
    const schedule = buildSchedule({
      principal: Money.of('100000', PHP),
      annualRate: '2.5',
      periods: 60,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
    });

    for (const entry of schedule.entries) {
      expect(entry.closingBalance.lessThanOrEqual(entry.openingBalance)).toBe(true);
      expect(entry.principal.isNegative()).toBe(false);
    }
  });
});

describe('due dates', () => {
  it('advances monthly', () => {
    const schedule = buildSchedule({
      principal: Money.of('60000', PHP),
      annualRate: '0.12',
      periods: 3,
      frequency: 'MONTHLY',
      method: 'REDUCING_BALANCE',
      firstDueDate: new Date('2026-09-15T00:00:00Z'),
    });
    expect(schedule.entries.map((entry) => entry.dueDate.toISOString().slice(0, 10))).toEqual([
      '2026-09-15',
      '2026-10-15',
      '2026-11-15',
    ]);
  });

  it('clamps to the end of a short month instead of rolling into the next', () => {
    // A loan due on the 31st has a February instalment due on the 28th. Naive
    // month arithmetic rolls over to 3 March and shifts every later date.
    const january31 = new Date('2027-01-31T00:00:00Z');
    expect(addPeriod(january31, 'MONTHLY').toISOString().slice(0, 10)).toBe('2027-02-28');
  });

  it('clamps correctly in a leap year', () => {
    const january31 = new Date('2028-01-31T00:00:00Z');
    expect(addPeriod(january31, 'MONTHLY').toISOString().slice(0, 10)).toBe('2028-02-29');
  });

  it('advances weekly and fortnightly by days', () => {
    const start = new Date('2026-09-15T00:00:00Z');
    expect(addPeriod(start, 'WEEKLY').toISOString().slice(0, 10)).toBe('2026-09-22');
    expect(addPeriod(start, 'BIWEEKLY').toISOString().slice(0, 10)).toBe('2026-09-29');
  });
});

describe('effectiveAnnualRate', () => {
  it('recovers the nominal rate of a reducing-balance loan', () => {
    const instalment = annuityInstalment(100000, periodicRate(0.12, 'MONTHLY'), 12);
    const effective = effectiveAnnualRate(100000, instalment, 12, 'MONTHLY');
    expect(effective.toDecimalPlaces(6).toNumber()).toBeCloseTo(0.12, 5);
  });

  it('shows a flat rate as roughly double its nominal value', () => {
    // 12% flat over 24 months is close to 21–22% reducing balance. This is the
    // number a disclosure statement has to carry.
    const instalment = flatInstalment(80000, 0.12, 24, 'MONTHLY');
    const effective = effectiveAnnualRate(80000, instalment, 24, 'MONTHLY');
    expect(effective.toNumber()).toBeGreaterThan(0.2);
    expect(effective.toNumber()).toBeLessThan(0.24);
  });

  it('returns zero for an interest-free loan', () => {
    expect(effectiveAnnualRate(120000, 10000, 12, 'MONTHLY').toNumber()).toBe(0);
  });
});
