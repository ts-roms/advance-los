import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '@los/auth';
import { ProductCatalogueService } from '../application/product-catalogue.service';
import { QuoteRequestDto } from './product.dto';

/**
 * Public product catalogue.
 *
 * These endpoints are unauthenticated on purpose: a prospective borrower must be
 * able to see what is offered and model a repayment before creating an account.
 * Nothing here is customer-specific, so there is nothing to leak.
 *
 * They are rate-limited more tightly than authenticated routes precisely because
 * they are open — quoting builds a full amortisation schedule, and a 360-row
 * schedule computed in a loop is a cheap way to burn CPU on someone else's
 * behalf.
 */
@ApiTags('Products')
@Controller({ path: 'products', version: '1' })
export class ProductsController {
  constructor(private readonly catalogue: ProductCatalogueService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'List the loan products currently offered.' })
  async list() {
    const products = await this.catalogue.listProducts();
    return { items: products };
  }

  @Get(':code')
  @Public()
  @ApiOperation({
    summary: 'Get the terms currently in force for a product.',
    description:
      'Returns the effective product version: amount and term bounds, pricing, eligibility ' +
      'thresholds, required documents and structural flags. The wizard uses this to decide ' +
      'which steps to render.',
  })
  async getOne(@Param('code') code: string) {
    const version = await this.catalogue.getEffectiveVersion(code);

    return {
      versionId: version.versionId,
      versionNumber: version.versionNumber,
      product: version.product,
      currency: version.terms.currency,
      amount: {
        min: version.terms.minAmount,
        max: version.terms.maxAmount,
        step: version.terms.amountStep,
      },
      term: {
        minMonths: version.terms.minTermMonths,
        maxMonths: version.terms.maxTermMonths,
        allowedMonths: version.terms.allowedTermMonths ?? [],
      },
      pricing: {
        interestMethod: version.terms.interestMethod,
        repaymentFrequency: version.terms.repaymentFrequency,
        baseAnnualRate: version.terms.baseAnnualRate,
      },
      thresholds: version.thresholds,
      structure: version.structure,
      fees: version.terms.fees.map((fee) => ({
        type: fee.type,
        name: fee.name,
        calculation: fee.calculation,
        timing: fee.timing,
        amount: fee.amount,
        rate: fee.rate,
      })),
      documentRequirements: version.documentRequirements,
    };
  }

  @Post(':code/quote')
  @Public()
  // Deliberately tighter than the global limit: each call builds a full
  // amortisation schedule.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Produce a repayment illustration.',
    description:
      'All amounts are decimal strings with an explicit currency. Never parse them as JSON ' +
      'numbers — doing so reintroduces the floating point error the platform exists to avoid.',
  })
  async quote(@Param('code') code: string, @Body() body: QuoteRequestDto) {
    const { version, quote } = await this.catalogue.quoteProduct({
      productCode: code,
      amount: body.amount,
      termMonths: body.termMonths,
      collateralValue: body.collateralValue ?? null,
    });

    return {
      productCode: version.product.code,
      productVersionId: version.versionId,
      currency: quote.currency,
      amount: quote.amount.toJSON().amount,
      termMonths: quote.termMonths,
      annualRate: quote.annualRate,
      effectiveAnnualRate: quote.effectiveAnnualRate,
      interestMethod: quote.interestMethod,
      instalment: quote.instalment.toJSON().amount,
      finalInstalment: quote.finalInstalment.toJSON().amount,
      totalInterest: quote.totalInterest.toJSON().amount,
      totalFees: quote.totalFees.toJSON().amount,
      totalRepayable: quote.totalRepayable.toJSON().amount,
      // The number that matters most to a borrower and is most often buried:
      // what actually reaches their account.
      netProceeds: quote.netProceeds.toJSON().amount,
      firstDueDate: quote.firstDueDate.toISOString(),
      fees: quote.feeSummary.fees.map((fee) => ({
        type: fee.type,
        name: fee.name,
        timing: fee.timing,
        amount: fee.amount.toJSON().amount,
      })),
      schedule: quote.schedule.entries.map((entry) => ({
        periodNumber: entry.periodNumber,
        dueDate: entry.dueDate.toISOString().slice(0, 10),
        openingBalance: entry.openingBalance.toJSON().amount,
        instalment: entry.instalment.toJSON().amount,
        principal: entry.principal.toJSON().amount,
        interest: entry.interest.toJSON().amount,
        closingBalance: entry.closingBalance.toJSON().amount,
      })),
    };
  }
}
