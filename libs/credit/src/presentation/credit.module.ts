import { Module } from '@nestjs/common';
import { CreditServicesModule } from '../application/credit-services.module';
import { CreditController } from './credit.controller';

/**
 * The credit context's HTTP surface.
 *
 * Services come from CreditServicesModule, which the worker imports directly.
 */
@Module({
  imports: [CreditServicesModule],
  controllers: [CreditController],
  exports: [CreditServicesModule],
})
export class CreditModule {}
