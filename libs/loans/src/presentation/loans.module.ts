import { Module } from '@nestjs/common';
import { LoanServicesModule } from '../application/loan-services.module';
import { LoansController } from './loans.controller';

/**
 * The servicing context's HTTP surface.
 *
 * Services come from LoanServicesModule, which the worker imports directly so
 * the nightly run does not drag controllers into a process with no HTTP layer.
 */
@Module({
  imports: [LoanServicesModule],
  controllers: [LoansController],
  exports: [LoanServicesModule],
})
export class LoansModule {}
