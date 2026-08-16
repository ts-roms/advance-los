import { describe, expect, it } from 'vitest';
import { Money } from '@los/shared';
import {
  accrualsDue,
  assessDelinquency,
  bucketFor,
  daysBetween,
  type AccrualDue,
  type DelinquencyPolicy,
  type OutstandingPeriod,
} from './delinquency';

const PHP = 'PHP' as const;
const money = (amount: string) => Money.of(amount, PHP);
const date = (iso: string) => new Date(`${iso}T00:00:00Z`);

const POLICY: DelinquencyPolicy = {
  gracePeriodDays: 5,
  penaltyGraceDays: 5,
  latePenaltyRate: '0.02',
};

function period(overrides: Partial<OutstandingPeriod> & { periodNumber: number; dueDate: Date }): OutstandingPeriod {
  return {
    scheduleEntryId: `sch-${overrides.periodNumber}`,
    instalment: money('5000'),
    outstanding: money('5000'),
    penaltyCharged: Money.zero(PHP),
    ...overrides,
  };
}

describe('daysBetween', () => {
  it('counts whole days', () => {
    expect(daysBetween(date('2026-09-01'), date('2026-09-15'))).toBe(14);
  });

  it('ignores the time of day', () => {
    // The job running at 23:00 must not age a loan by a day more than the same
    // job running at 09:00.
    const evening = new Date('2026-09-15T23:59:00Z');
    const morning = new Date('2026-09-15T00:01:00Z');
    expect(daysBetween(date('2026-09-01'), evening)).toBe(
      daysBetween(date('2026-09-01'), morning),
    );
  });

  it('is negative before the date', () => {
    expect(daysBetween(date('2026-09-15'), date('2026-09-01'))).toBe(-14);
  });
});

describe('bucketFor', () => {
  it('places each boundary in the lower bucket', () => {
    expect(bucketFor(0)).toBe('CURRENT');
    expect(bucketFor(1)).toBe('DPD_1_30');
    expect(bucketFor(30)).toBe('DPD_1_30');
    expect(bucketFor(31)).toBe('DPD_31_60');
    expect(bucketFor(60)).toBe('DPD_31_60');
    expect(bucketFor(90)).toBe('DPD_61_90');
    expect(bucketFor(180)).toBe('DPD_91_180');
    expect(bucketFor(181)).toBe('DPD_180_PLUS');
  });
});

describe('assessDelinquency', () => {
  it('reports a current loan as current', () => {
    const result = assessDelinquency(
      [period({ periodNumber: 1, dueDate: date('2026-10-15') })],
      POLICY,
      date('2026-09-20'),
      PHP,
    );
    expect(result.daysPastDue).toBe(0);
    expect(result.bucket).toBe('CURRENT');
    expect(result.amountOverdue.isZero()).toBe(true);
  });

  it('does not age a loan inside the grace period', () => {
    const result = assessDelinquency(
      [period({ periodNumber: 1, dueDate: date('2026-09-15') })],
      POLICY,
      date('2026-09-19'), // 4 days, inside the 5-day grace
      PHP,
    );
    expect(result.daysPastDue).toBe(0);
    expect(result.bucket).toBe('CURRENT');
  });

  it('still counts the amount as overdue inside grace', () => {
    // Grace suppresses the status, not the arithmetic: the money is late even
    // when the borrower is not yet treated as delinquent.
    const result = assessDelinquency(
      [period({ periodNumber: 1, dueDate: date('2026-09-15') })],
      POLICY,
      date('2026-09-19'),
      PHP,
    );
    expect(result.amountOverdue.toString()).toBe('5000.0000');
  });

  it('measures from the oldest unpaid period, not the newest', () => {
    // The defect this guards against: measuring from the most recent overdue
    // period resets the clock every time another instalment falls due, so an
    // account can fall further behind while staying in the mildest bucket.
    const result = assessDelinquency(
      [
        period({ periodNumber: 1, dueDate: date('2026-06-15') }),
        period({ periodNumber: 2, dueDate: date('2026-07-15') }),
        period({ periodNumber: 3, dueDate: date('2026-08-15') }),
      ],
      POLICY,
      date('2026-09-15'),
      PHP,
    );
    expect(result.daysPastDue).toBe(92);
    expect(result.oldestOverduePeriod).toBe(1);
    expect(result.bucket).toBe('DPD_91_180');
    expect(result.amountOverdue.toString()).toBe('15000.0000');
  });

  it('ignores a period that has been settled', () => {
    const result = assessDelinquency(
      [
        period({ periodNumber: 1, dueDate: date('2026-06-15'), outstanding: Money.zero(PHP) }),
        period({ periodNumber: 2, dueDate: date('2026-08-15') }),
      ],
      POLICY,
      date('2026-09-15'),
      PHP,
    );
    expect(result.oldestOverduePeriod).toBe(2);
    expect(result.daysPastDue).toBe(31);
  });

  describe('late charges', () => {
    it('charges the rate against the instalment once past grace', () => {
      const result = assessDelinquency(
        [period({ periodNumber: 1, dueDate: date('2026-08-15') })],
        POLICY,
        date('2026-09-15'),
        PHP,
      );
      expect(result.penalties).toHaveLength(1);
      expect(result.penalties[0]?.amount.toString()).toBe('100.0000');
    });

    it('does not charge inside the penalty grace period', () => {
      const result = assessDelinquency(
        [period({ periodNumber: 1, dueDate: date('2026-09-15') })],
        POLICY,
        date('2026-09-19'),
        PHP,
      );
      expect(result.penalties).toEqual([]);
    });

    it('never charges the same period twice', () => {
      // The job runs nightly. Without this, a period a month overdue would
      // accumulate thirty late charges instead of one.
      const result = assessDelinquency(
        [period({ periodNumber: 1, dueDate: date('2026-08-15'), penaltyCharged: money('100') })],
        POLICY,
        date('2026-09-15'),
        PHP,
      );
      expect(result.penalties).toEqual([]);
    });

    it('charges each overdue period separately', () => {
      const result = assessDelinquency(
        [
          period({ periodNumber: 1, dueDate: date('2026-07-15') }),
          period({ periodNumber: 2, dueDate: date('2026-08-15') }),
        ],
        POLICY,
        date('2026-09-15'),
        PHP,
      );
      expect(result.penalties.map((p) => p.periodNumber)).toEqual([1, 2]);
    });

    it('charges nothing when the product defines no penalty rate', () => {
      const result = assessDelinquency(
        [period({ periodNumber: 1, dueDate: date('2026-07-15') })],
        { ...POLICY, latePenaltyRate: null },
        date('2026-09-15'),
        PHP,
      );
      expect(result.penalties).toEqual([]);
      // Still delinquent — no penalty is not the same as not late.
      expect(result.daysPastDue).toBe(62);
    });
  });

  it('handles a loan with no periods at all', () => {
    const result = assessDelinquency([], POLICY, date('2026-09-15'), PHP);
    expect(result.daysPastDue).toBe(0);
    expect(result.amountOverdue.isZero()).toBe(true);
  });
});

describe('accrualsDue', () => {
  function accrual(overrides: Partial<AccrualDue> & { periodNumber: number; dueDate: Date }): AccrualDue {
    return {
      scheduleEntryId: `sch-${overrides.periodNumber}`,
      scheduled: money('900'),
      accrued: Money.zero(PHP),
      ...overrides,
    };
  }

  it('accrues a period that has fallen due', () => {
    const due = accrualsDue([accrual({ periodNumber: 1, dueDate: date('2026-09-15') })], date('2026-09-15'));
    expect(due).toHaveLength(1);
    expect(due[0]?.amount.toString()).toBe('900.0000');
  });

  it('does not accrue a future period', () => {
    // Accruing the whole schedule up front would tell a borrower one month into
    // a two-year loan that they owe every peso of interest.
    const due = accrualsDue([accrual({ periodNumber: 2, dueDate: date('2026-10-15') })], date('2026-09-15'));
    expect(due).toEqual([]);
  });

  it('accrues only the shortfall when a payment already raised part of it', () => {
    // The payment path raises a period's interest early when a payment settles
    // it. Whichever runs first, the total accrued must be the same.
    const due = accrualsDue(
      [accrual({ periodNumber: 1, dueDate: date('2026-09-15'), accrued: money('400') })],
      date('2026-09-20'),
    );
    expect(due[0]?.amount.toString()).toBe('500.0000');
  });

  it('skips a period the payment path already accrued in full', () => {
    const due = accrualsDue(
      [accrual({ periodNumber: 1, dueDate: date('2026-09-15'), accrued: money('900') })],
      date('2026-09-20'),
    );
    expect(due).toEqual([]);
  });

  it('is idempotent across runs', () => {
    // Re-running the job the next night must find nothing, because the first
    // run's accrual is now reflected in `accrued`.
    const first = accrualsDue([accrual({ periodNumber: 1, dueDate: date('2026-09-15') })], date('2026-09-16'));
    expect(first).toHaveLength(1);

    const accrued = first[0]?.amount ?? Money.zero(PHP);
    const second = accrualsDue(
      [accrual({ periodNumber: 1, dueDate: date('2026-09-15'), accrued })],
      date('2026-09-17'),
    );
    expect(second).toEqual([]);
  });
});
