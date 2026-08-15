/**
 * The payment rail abstraction.
 *
 * The loan domain never learns which provider moves the money. That matters
 * more here than in most integrations: rails differ by country, get replaced,
 * and a single institution routes through several at once — InstaPay under a
 * threshold, PESONet above it, a dealer's own account for vehicle finance.
 * Coupling disbursement to one provider's SDK would put that routing decision
 * inside the lending code.
 *
 * Every implementation must be **idempotent on `reference`**. The caller
 * supplies a stable reference derived from the disbursement, and a provider that
 * has already seen it must return the original result rather than paying twice.
 * This is the last line of defence beneath the database's unique constraint on
 * the idempotency key.
 */

export interface PayoutRequest {
  /** Stable, caller-supplied. The idempotency key at the rail. */
  reference: string;
  /** Decimal string, never a number. */
  amount: string;
  currency: string;
  beneficiaryName: string;
  beneficiaryAccountNumber: string;
  beneficiaryBankCode?: string | null;
  /** Shown on the beneficiary's statement. */
  narrative: string;
}

export const PayoutStatus = {
  /** Accepted by the rail; settlement is asynchronous. */
  IN_TRANSIT: 'IN_TRANSIT',
  SETTLED: 'SETTLED',
  FAILED: 'FAILED',
} as const;
export type PayoutStatus = (typeof PayoutStatus)[keyof typeof PayoutStatus];

export interface PayoutResult {
  status: PayoutStatus;
  /** The provider's own identifier, for reconciliation and support. */
  providerReference: string;
  /** Raw response, retained verbatim for dispute resolution. */
  providerResponse: Record<string, unknown>;
  failureReason?: string;
  /**
   * True when the provider recognised the reference and returned an earlier
   * result rather than moving money again. Surfaced so the caller can log a
   * genuine duplicate rather than treating it as a fresh payment.
   */
  wasDuplicate: boolean;
}

export interface PaymentProvider {
  readonly name: string;
  /** Whether this rail can carry the amount and currency. */
  supports(input: { amount: string; currency: string }): boolean;
  payout(request: PayoutRequest): Promise<PayoutResult>;
  /** Polls a previously submitted payout. Used by the settlement reconciler. */
  status(providerReference: string): Promise<PayoutResult>;
}

export const PAYMENT_PROVIDER = Symbol('PaymentProvider');
