import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  PayoutStatus,
  type PaymentProvider,
  type PayoutRequest,
  type PayoutResult,
} from '../domain/payment-provider';

/**
 * A deterministic in-process payment rail for development and tests.
 *
 * This is a **real implementation of the port**, not a stub that pretends a live
 * rail is connected. It genuinely remembers references, genuinely returns the
 * original result on a duplicate, and genuinely fails for the cases a real rail
 * fails on. What it does not do is move money — which is the honest difference,
 * and why the provider name it reports is `mock`.
 *
 * Failures are deterministic rather than random: an account number ending in
 * `0000` always fails, one ending `9999` always stays in transit. Random
 * failures would make tests flaky and demos unrepeatable; deterministic ones let
 * a developer exercise the failure path on purpose.
 */
@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly name = 'mock';

  private readonly logger = new Logger(MockPaymentProvider.name);

  /** Reference → the result first returned for it. */
  private readonly seen = new Map<string, PayoutResult>();

  supports(): boolean {
    return true;
  }

  async payout(request: PayoutRequest): Promise<PayoutResult> {
    const existing = this.seen.get(request.reference);
    if (existing) {
      // The behaviour that matters: a repeated reference never pays twice.
      this.logger.warn(
        `Duplicate payout reference ${request.reference}; returning the original result.`,
      );
      return { ...existing, wasDuplicate: true };
    }

    const account = request.beneficiaryAccountNumber;
    const providerReference = `MOCK-${createHash('sha256')
      .update(request.reference)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase()}`;

    let result: PayoutResult;

    if (account.endsWith('0000')) {
      result = {
        status: PayoutStatus.FAILED,
        providerReference,
        providerResponse: { code: 'ACCOUNT_INVALID', account: `****${account.slice(-4)}` },
        failureReason: 'The beneficiary account could not be validated.',
        wasDuplicate: false,
      };
    } else if (account.endsWith('9999')) {
      result = {
        status: PayoutStatus.IN_TRANSIT,
        providerReference,
        providerResponse: { code: 'ACCEPTED', settlementWindow: 'NEXT_CYCLE' },
        wasDuplicate: false,
      };
    } else {
      result = {
        status: PayoutStatus.SETTLED,
        providerReference,
        providerResponse: {
          code: 'SETTLED',
          amount: request.amount,
          currency: request.currency,
        },
        wasDuplicate: false,
      };
    }

    this.seen.set(request.reference, result);
    return result;
  }

  async status(providerReference: string): Promise<PayoutResult> {
    for (const result of this.seen.values()) {
      if (result.providerReference === providerReference) {
        return { ...result, wasDuplicate: true };
      }
    }

    return {
      status: PayoutStatus.FAILED,
      providerReference,
      providerResponse: { code: 'UNKNOWN_REFERENCE' },
      failureReason: 'No payout is known by that reference.',
      wasDuplicate: false,
    };
  }
}
