import { Module } from '@nestjs/common';
import { LoanProductsModule } from '@los/loan-products';
import { ApplicationService } from '../application/application.service';
import { APPLICATION_REPOSITORY } from '../domain/ports';
import { PrismaApplicationRepository } from '../infrastructure/prisma-application.repository';
import { ApplicationsController } from './applications.controller';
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
  controllers: [WizardController, ApplicationsController],
  providers: [
    ApplicationService,
    { provide: APPLICATION_REPOSITORY, useClass: PrismaApplicationRepository },
  ],
  exports: [ApplicationService],
})
export class LoanApplicationsModule {}
