import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PAYMENT_PROVIDER } from '../domain/payment-provider';
import { MockPaymentProvider } from '../infrastructure/mock-payment-provider';

/**
 * Binds the payment rail.
 *
 * Only the mock provider exists today. When a real rail is added it is
 * registered here and selected by configuration — no lending code changes,
 * which is the entire point of the port.
 */
@Global()
@Module({
  providers: [
    MockPaymentProvider,
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService, MockPaymentProvider],
      useFactory: (config: ConfigService, mock: MockPaymentProvider) => {
        const configured = config.get<string>('PAYMENT_DEFAULT_PROVIDER') ?? 'mock';
        if (configured !== 'mock') {
          // Fails loudly rather than silently falling back. A deployment that
          // believes it is on a live rail but is not would report successful
          // disbursements while moving no money at all.
          throw new Error(
            `Payment provider "${configured}" is not registered. Only "mock" is available.`,
          );
        }
        return mock;
      },
    },
  ],
  exports: [PAYMENT_PROVIDER],
})
export class PaymentsModule {}
