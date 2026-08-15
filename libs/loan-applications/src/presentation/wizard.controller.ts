import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public } from '@los/auth';
import { ProductCatalogueService } from '@los/loan-products';
import { deriveWizardSteps } from '../domain/wizard';

/**
 * The application form's shape, for a given product.
 *
 * The customer portal asks this before rendering anything, so the wizard is
 * driven by configuration rather than by a hard-coded step list that would have
 * to be kept in step with the backend by hand.
 *
 * Lives in the applications context rather than the products one because it
 * depends on both, and the tier rules only permit the dependency in that
 * direction: origination (tier 3) may read the product catalogue (tier 2), never
 * the reverse.
 */
@ApiTags('Applications')
@Controller({ path: 'applications', version: '1' })
export class WizardController {
  constructor(private readonly catalogue: ProductCatalogueService) {}

  @Get('wizard/:productCode')
  @Public()
  @ApiQuery({ name: 'civilStatus', required: false })
  @ApiQuery({ name: 'selfEmployed', required: false, type: Boolean })
  @ApiOperation({
    summary: 'Derive the wizard steps for a product.',
    description:
      'Which steps and sections appear is derived from the product version — a personal loan ' +
      'has no collateral step, a salary loan gains a payroll section, a housing loan gains ' +
      'property and title sections. Applicant context can add further sections, such as ' +
      'spousal consent for a married applicant pledging collateral.',
  })
  async wizard(
    @Param('productCode') productCode: string,
    @Query('civilStatus') civilStatus?: string,
    @Query('selfEmployed') selfEmployed?: string,
  ) {
    const version = await this.catalogue.getEffectiveVersion(productCode);

    const steps = deriveWizardSteps(
      {
        category: version.product.category,
        requiresCollateral: version.structure.requiresCollateral,
        requiresGuarantor: version.structure.requiresGuarantor,
        allowsCoBorrower: version.structure.allowsCoBorrower,
        maxCoBorrowers: version.structure.maxCoBorrowers,
        allowsTrancheDisbursement: version.structure.allowsTrancheDisbursement,
        disburseToDealer: version.structure.disburseToDealer,
      },
      {
        civilStatus: civilStatus ?? null,
        isSelfEmployed: selfEmployed === 'true',
      },
    );

    return {
      productCode: version.product.code,
      productName: version.product.name,
      // Returned so the client can pin the version it was quoted under when it
      // eventually creates the application.
      productVersionId: version.versionId,
      totalSteps: steps.length,
      steps: steps.map((step) => ({
        id: step.id,
        label: step.label,
        description: step.description,
        sections: step.sections,
      })),
    };
  }
}
