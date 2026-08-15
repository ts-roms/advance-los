import { Module } from '@nestjs/common';
import { LoanProductsModule } from '@los/loan-products';
import { WizardController } from './wizard.controller';

/**
 * Composition root for the origination context.
 *
 * Imports the product catalogue rather than reaching into its repository: the
 * dependency runs through a published service, which is what keeps the two
 * contexts separable later.
 */
@Module({
  imports: [LoanProductsModule],
  controllers: [WizardController],
})
export class LoanApplicationsModule {}
