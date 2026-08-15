import { beforeEach, describe, expect, it } from 'vitest';
import { PayoutStatus, type PayoutRequest } from '../domain/payment-provider';
import { MockPaymentProvider } from './mock-payment-provider';

function request(overrides: Partial<PayoutRequest> = {}): PayoutRequest {
  return {
    reference: 'disb-0001',
    amount: '58710.0000',
    currency: 'PHP',
    method: 'INSTAPAY',
    beneficiaryName: 'Maria Clara Dela Cruz',
    beneficiaryAccountNumber: '1234567890',
    beneficiaryBank: 'BDO',
    ...overrides,
  };
}

describe('MockPaymentProvider', () => {
  let provider: MockPaymentProvider;

  beforeEach(() => {
    provider = new MockPaymentProvider();
  });

  it('reports itself as a mock', () => {
    // The name is how an operator tells a demo from a live payout. It must never
    // be dressed up as a real rail.
    expect(provider.name).toBe('mock');
  });

  it('settles an ordinary payout', async () => {
    const result = await provider.payout(request());
    expect(result.status).toBe(PayoutStatus.SETTLED);
    expect(result.wasDuplicate).toBe(false);
    expect(result.failureReason).toBeUndefined();
  });

  it('derives the provider reference from the request reference alone', async () => {
    // Determinism is the point: the same disbursement replayed after a crash
    // must resolve to the same provider reference, on a fresh process too.
    const first = await provider.payout(request());
    const other = await new MockPaymentProvider().payout(
      request({ amount: '1.0000', beneficiaryName: 'Someone Else' }),
    );
    expect(other.providerReference).toBe(first.providerReference);
  });

  it('gives different references to different payouts', async () => {
    const a = await provider.payout(request({ reference: 'disb-0001' }));
    const b = await provider.payout(request({ reference: 'disb-0002' }));
    expect(a.providerReference).not.toBe(b.providerReference);
  });

  describe('duplicate handling', () => {
    it('returns the original result instead of paying twice', async () => {
      const first = await provider.payout(request());
      const second = await provider.payout(request({ amount: '999999.0000' }));

      expect(second.providerReference).toBe(first.providerReference);
      expect(second.status).toBe(first.status);
      // Even with a different amount, the second call must not be treated as a
      // new payout — the reference is the identity of the money movement.
      expect(second.providerResponse).toEqual(first.providerResponse);
    });

    it('flags the repeat so the caller can tell a replay from a fresh payout', async () => {
      await provider.payout(request());
      expect((await provider.payout(request())).wasDuplicate).toBe(true);
    });

    it('replays a failure as a failure, not as a success', async () => {
      const first = await provider.payout(request({ beneficiaryAccountNumber: '12340000' }));
      const second = await provider.payout(request({ beneficiaryAccountNumber: '12340000' }));
      expect(first.status).toBe(PayoutStatus.FAILED);
      expect(second.status).toBe(PayoutStatus.FAILED);
    });
  });

  describe('deterministic failure cases', () => {
    it('fails an account ending 0000 with a reason', async () => {
      const result = await provider.payout(request({ beneficiaryAccountNumber: '12340000' }));
      expect(result.status).toBe(PayoutStatus.FAILED);
      expect(result.failureReason).toMatch(/could not be validated/);
    });

    it('masks the account number in the failure response', async () => {
      // Provider responses are persisted and shown to staff; a full account
      // number does not belong in either place.
      const result = await provider.payout(request({ beneficiaryAccountNumber: '98761230000' }));
      expect(JSON.stringify(result.providerResponse)).not.toContain('98761230000');
      expect(result.providerResponse).toMatchObject({ account: '****0000' });
    });

    it('leaves an account ending 9999 in transit', async () => {
      const result = await provider.payout(request({ beneficiaryAccountNumber: '12349999' }));
      expect(result.status).toBe(PayoutStatus.IN_TRANSIT);
      expect(result.failureReason).toBeUndefined();
    });
  });

  describe('status lookup', () => {
    it('finds a payout it made', async () => {
      const paid = await provider.payout(request());
      const looked = await provider.status(paid.providerReference);
      expect(looked.status).toBe(PayoutStatus.SETTLED);
    });

    it('reports an unknown reference as failed rather than settled', async () => {
      // Defaulting an unknown reference to success would let a lost payout be
      // recorded as money delivered.
      const looked = await provider.status('MOCK-DOESNOTEXIST');
      expect(looked.status).toBe(PayoutStatus.FAILED);
      expect(looked.failureReason).toMatch(/No payout is known/);
    });
  });

  it('accepts every method the port defines', async () => {
    expect(provider.supports()).toBe(true);
  });
});
