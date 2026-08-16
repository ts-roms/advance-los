import { Module } from '@nestjs/common';
import { LoanProductsModule } from '@los/loan-products';
import { PaymentsModule } from '@los/payments';
import { BookingService } from './booking.service';
import { PaymentPostingService } from './payment-posting.service';
import { ServicingJobsService } from './servicing-jobs.service';
import { CollectionsService } from './collections.service';

/**
 * The servicing context's services, without its HTTP surface.
 *
 * Split out so the worker can run the nightly servicing pass without
 * instantiating controllers it will never route to — the same reason
 * `CreditServicesModule` exists. A worker that constructs the API's controllers
 * builds guards, pipes and route metadata for a process that never serves a
 * request, and fails at startup on anything HTTP-only that happens to be
 * missing there.
 */
@Module({
  imports: [LoanProductsModule, PaymentsModule],
  providers: [BookingService, PaymentPostingService, ServicingJobsService, CollectionsService],
  exports: [BookingService, PaymentPostingService, ServicingJobsService, CollectionsService],
})
export class LoanServicesModule {}
