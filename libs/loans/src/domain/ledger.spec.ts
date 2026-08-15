import { describe, expect, it } from 'vitest';
import { Money, sumMoney } from '@los/shared';
import {
  ENTRY_DIRECTION,
  LedgerEntryType,
  LedgerError,
  allocatePayment,
  deriveBalances,
  prepareEntry,
  type LedgerLine,
} from './ledger';

const PHP = 'PHP' as const;
const money = (amount: string) => Money.of(amount, PHP);
const DATE = new Date('2026-09-01T00:00:00Z');

function line(type: LedgerEntryType, amount: string): LedgerLine {
  return { type, direction: ENTRY_DIRECTION[type], amount: money(amount) };
}

describe('entry direction', () => {
  it('treats a disbursement as increasing what is owed', () => {
    expect(ENTRY_DIRECTION.DISBURSEMENT).toBe('DEBIT');
  });

  it('treats every kind of payment as reducing it', () => {
    expect(ENTRY_DIRECTION.PRINCIPAL_PAYMENT).toBe('CREDIT');
    expect(ENTRY_DIRECTION.INTEREST_PAYMENT).toBe('CREDIT');
    expect(ENTRY_DIRECTION.FEE_PAYMENT).toBe('CREDIT');
    expect(ENTRY_DIRECTION.PENALTY_PAYMENT).toBe('CREDIT');
  });

  it('treats charges and accruals as increasing it', () => {
    expect(ENTRY_DIRECTION.FEE_CHARGE).toBe('DEBIT');
    expect(ENTRY_DIRECTION.PENALTY_CHARGE).toBe('DEBIT');
    expect(ENTRY_DIRECTION.INTEREST_ACCRUAL).toBe('DEBIT');
  });

  it('assigns a direction to every entry type', () => {
    // A type added without a direction would post with `undefined` and corrupt
    // the running balance.
    for (const type of Object.values(LedgerEntryType)) {
      expect(ENTRY_DIRECTION[type], `no direction for ${type}`).toMatch(/^(DEBIT|CREDIT)$/);
    }
  });
});

describe('prepareEntry', () => {
  const base = { previousSequence: 4, currentBalance: money('100000') };

  it('increments the sequence', () => {
    const posted = prepareEntry({
      ...base,
      entry: {
        type: LedgerEntryType.PRINCIPAL_PAYMENT,
        amount: money('5000'),
        effectiveDate: DATE,
        sourceType: 'PAYMENT',
      },
    });
    expect(posted.sequenceNumber).toBe(5);
  });

  it('increases the balance on a debit', () => {
    const posted = prepareEntry({
      ...base,
      entry: {
        type: LedgerEntryType.FEE_CHARGE,
        amount: money('500'),
        effectiveDate: DATE,
        sourceType: 'FEE',
      },
    });
    expect(posted.balanceAfter.toString()).toBe('100500.0000');
  });

  it('reduces the balance on a credit', () => {
    const posted = prepareEntry({
      ...base,
      entry: {
        type: LedgerEntryType.PRINCIPAL_PAYMENT,
        amount: money('5000'),
        effectiveDate: DATE,
        sourceType: 'PAYMENT',
      },
    });
    expect(posted.balanceAfter.toString()).toBe('95000.0000');
  });

  it('rejects a non-positive amount', () => {
    // Direction carries the sign; a negative amount would invert the entry.
    expect(() =>
      prepareEntry({
        ...base,
        entry: {
          type: LedgerEntryType.PRINCIPAL_PAYMENT,
          amount: money('-100'),
          effectiveDate: DATE,
          sourceType: 'PAYMENT',
        },
      }),
    ).toThrow(LedgerError);

    expect(() =>
      prepareEntry({
        ...base,
        entry: {
          type: LedgerEntryType.PRINCIPAL_PAYMENT,
          amount: Money.zero(PHP),
          effectiveDate: DATE,
          sourceType: 'PAYMENT',
        },
      }),
    ).toThrow(/positive/);
  });

  it('refuses to post a foreign currency to an account', () => {
    expect(() =>
      prepareEntry({
        ...base,
        entry: {
          type: LedgerEntryType.PRINCIPAL_PAYMENT,
          amount: Money.of('100', 'USD'),
          effectiveDate: DATE,
          sourceType: 'PAYMENT',
        },
      }),
    ).toThrow(/USD/);
  });

  it('refuses a reversal that names no target', () => {
    // An unattributed reversal is an unexplained movement of money.
    expect(() =>
      prepareEntry({
        ...base,
        entry: {
          type: LedgerEntryType.REVERSAL,
          amount: money('100'),
          effectiveDate: DATE,
          sourceType: 'CORRECTION',
        },
      }),
    ).toThrow(/reverses/);
  });

  it('lets a reversal state its own direction', () => {
    // A reversal moves opposite to whatever it undoes, so the caller decides.
    const posted = prepareEntry({
      ...base,
      entry: {
        type: LedgerEntryType.REVERSAL,
        amount: money('5000'),
        effectiveDate: DATE,
        sourceType: 'CORRECTION',
        reversesEntryId: 'entry-3',
        direction: 'DEBIT',
      },
    });
    expect(posted.direction).toBe('DEBIT');
    expect(posted.balanceAfter.toString()).toBe('105000.0000');
  });
});

describe('deriveBalances', () => {
  it('computes the balance of a freshly disbursed loan', () => {
    const balances = deriveBalances([line(LedgerEntryType.DISBURSEMENT, '60000')], PHP);
    expect(balances.principalBalance.toString()).toBe('60000.0000');
    expect(balances.totalOutstanding.toString()).toBe('60000.0000');
    expect(balances.totalPaid.isZero()).toBe(true);
  });

  it('reduces principal as it is repaid', () => {
    const balances = deriveBalances(
      [
        line(LedgerEntryType.DISBURSEMENT, '60000'),
        line(LedgerEntryType.PRINCIPAL_PAYMENT, '4500'),
        line(LedgerEntryType.PRINCIPAL_PAYMENT, '4600'),
      ],
      PHP,
    );
    expect(balances.principalBalance.toString()).toBe('50900.0000');
    expect(balances.totalPaid.toString()).toBe('9100.0000');
  });

  it('tracks interest, fees and penalties separately', () => {
    const balances = deriveBalances(
      [
        line(LedgerEntryType.DISBURSEMENT, '60000'),
        line(LedgerEntryType.INTEREST_ACCRUAL, '900'),
        line(LedgerEntryType.INTEREST_PAYMENT, '400'),
        line(LedgerEntryType.FEE_CHARGE, '500'),
        line(LedgerEntryType.PENALTY_CHARGE, '200'),
        line(LedgerEntryType.PENALTY_WAIVER, '50'),
      ],
      PHP,
    );
    expect(balances.interestBalance.toString()).toBe('500.0000');
    expect(balances.feeBalance.toString()).toBe('500.0000');
    // A waiver reduces the penalty owed without being a payment.
    expect(balances.penaltyBalance.toString()).toBe('150.0000');
    expect(balances.totalPaid.toString()).toBe('400.0000');
  });

  it('does not count a waiver or a write-off as money received', () => {
    const balances = deriveBalances(
      [
        line(LedgerEntryType.DISBURSEMENT, '60000'),
        line(LedgerEntryType.WRITE_OFF, '60000'),
        line(LedgerEntryType.PENALTY_CHARGE, '500'),
        line(LedgerEntryType.PENALTY_WAIVER, '500'),
      ],
      PHP,
    );
    expect(balances.principalBalance.isZero()).toBe(true);
    expect(balances.penaltyBalance.isZero()).toBe(true);
    // Nothing was actually paid — reporting a write-off as a receipt would
    // overstate collections.
    expect(balances.totalPaid.isZero()).toBe(true);
  });

  it('reaches exactly zero when a loan is fully repaid', () => {
    const balances = deriveBalances(
      [
        line(LedgerEntryType.DISBURSEMENT, '60000'),
        line(LedgerEntryType.INTEREST_ACCRUAL, '3600'),
        line(LedgerEntryType.PRINCIPAL_PAYMENT, '60000'),
        line(LedgerEntryType.INTEREST_PAYMENT, '3600'),
      ],
      PHP,
    );
    expect(balances.totalOutstanding.toString()).toBe('0.0000');
    expect(balances.totalPaid.toString()).toBe('63600.0000');
  });

  it('returns zero balances for an empty ledger', () => {
    expect(deriveBalances([], PHP).totalOutstanding.isZero()).toBe(true);
  });
});

describe('payment allocation', () => {
  const buckets = [
    { type: LedgerEntryType.PENALTY_PAYMENT, due: money('200') },
    { type: LedgerEntryType.FEE_PAYMENT, due: money('300') },
    { type: LedgerEntryType.INTEREST_PAYMENT, due: money('900') },
    { type: LedgerEntryType.PRINCIPAL_PAYMENT, due: money('4600') },
  ] as const;

  it('applies the waterfall: penalties, fees, interest, then principal', () => {
    // Applying to principal first would leave penalties quietly accruing.
    const result = allocatePayment(money('6000'), buckets);
    expect(result.allocations.map((a) => [a.type, a.applied.toString()])).toEqual([
      ['PENALTY_PAYMENT', '200.0000'],
      ['FEE_PAYMENT', '300.0000'],
      ['INTEREST_PAYMENT', '900.0000'],
      ['PRINCIPAL_PAYMENT', '4600.0000'],
    ]);
  });

  it('stops when the payment runs out, mid-bucket', () => {
    const result = allocatePayment(money('700'), buckets);
    expect(result.allocations.map((a) => [a.type, a.applied.toString()])).toEqual([
      ['PENALTY_PAYMENT', '200.0000'],
      ['FEE_PAYMENT', '300.0000'],
      // 200 of the 900 interest due.
      ['INTEREST_PAYMENT', '200.0000'],
    ]);
    expect(result.unapplied.isZero()).toBe(true);
  });

  it('never allocates more than a bucket is owed', () => {
    const result = allocatePayment(money('100000'), buckets);
    const total = sumMoney(result.allocations.map((a) => a.applied), PHP);
    expect(total.toString()).toBe('6000.0000');
  });

  it('returns the surplus rather than forcing it somewhere', () => {
    // An overpayment is a real event — early settlement, a rounding surplus —
    // and servicing decides what happens to it.
    const result = allocatePayment(money('6500'), buckets);
    expect(result.unapplied.toString()).toBe('500.0000');
  });

  it('never loses a centavo: allocations plus surplus equal the payment', () => {
    for (const amount of ['0.01', '199.99', '1000', '5999.99', '6000', '12345.67']) {
      const payment = money(amount);
      const result = allocatePayment(payment, buckets);
      const total = sumMoney(result.allocations.map((a) => a.applied), PHP).plus(result.unapplied);
      expect(total.equals(payment), `lost money allocating ${amount}`).toBe(true);
    }
  });

  it('skips buckets with nothing due', () => {
    const result = allocatePayment(money('5000'), [
      { type: LedgerEntryType.PENALTY_PAYMENT, due: Money.zero(PHP) },
      { type: LedgerEntryType.PRINCIPAL_PAYMENT, due: money('4600') },
    ]);
    expect(result.allocations.map((a) => a.type)).toEqual(['PRINCIPAL_PAYMENT']);
    expect(result.unapplied.toString()).toBe('400.0000');
  });

  it('allocates nothing for a zero payment', () => {
    const result = allocatePayment(Money.zero(PHP), buckets);
    expect(result.allocations).toEqual([]);
    expect(result.unapplied.isZero()).toBe(true);
  });
});
