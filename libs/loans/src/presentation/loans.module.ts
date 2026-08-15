import { Module } from '@nestjs/common';
import { LoanProductsModule } from '@los/loan-products';
import { PaymentsModule } from '@los/payments';
import { BookingService } from '../application/booking.service';
import { PaymentPostingService } from '../application/payment-posting.service';
import { LoansController } from './loans.controller';

/**
 * The servicing context's HTTP surface.
 *
 * Depends on the product catalogue to re-quote against a pinned version, and on
 * the payment port to release funds — never on a specific rail.
 */
@Module({
  imports: [LoanProductsModule, PaymentsModule],
  controllers: [LoansController],
  providers: [BookingService, PaymentPostingService],
  exports: [BookingService, PaymentPostingService],
})
export class LoansModule {}
