import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Money, ApiErrorCode } from '@los/shared';
import { PRODUCT_REPOSITORY, type EffectiveProductVersion, type ProductRepository, type ProductSummary } from '../domain/ports';
import { quote, validateQuoteRequest, type Quote } from '../domain/quote';

/**
 * Product catalogue use cases.
 *
 * Orchestration only: it resolves the effective product version through a port
 * and hands the pricing work to the pure domain functions. No arithmetic lives
 * here, and no persistence — which is why the interesting logic is unit-tested
 * without a database and this layer stays thin enough to read.
 */
@Injectable()
export class ProductCatalogueService {
  constructor(
    @Inject(PRODUCT_REPOSITORY) private readonly products: ProductRepository,
  ) {}

  async listProducts(): Promise<ProductSummary[]> {
    return this.products.listActiveProducts();
  }

  /**
   * Resolves the terms in force for a product now.
   *
   * A product with no effective version is reported distinctly from one that
   * does not exist: the first is a temporary state a customer can be told about,
   * the second is a bad URL.
   */
  async getEffectiveVersion(productCode: string, at = new Date()): Promise<EffectiveProductVersion> {
    const version = await this.products.findEffectiveVersion(productCode, at);
    if (version) return version;

    // Distinguish a bad URL from a product that exists but is between versions.
    // Collapsing the two would tell a customer that a product we have never
    // offered is "temporarily unavailable", and would hide a genuine
    // configuration gap from staff.
    const product = await this.products.findProductByCode(productCode);
    if (!product) {
      throw new NotFoundException({
        code: ApiErrorCode.PRODUCT_NOT_FOUND,
        message: 'No such product.',
      });
    }

    throw new NotFoundException({
      code: ApiErrorCode.NO_EFFECTIVE_PRODUCT_VERSION,
      message: 'This product is not currently accepting applications.',
    });
  }

  /**
   * Produces an illustration for a requested amount and term.
   *
   * Quoting against the *effective* version rather than a caller-supplied
   * version id is deliberate: a customer must never be shown terms that are no
   * longer offered. Applications pin their version at creation, and re-quoting
   * an existing application uses `quoteForVersion` below.
   */
  async quoteProduct(input: {
    productCode: string;
    amount: string;
    termMonths: number;
    riskGrade?: string | null;
    collateralValue?: string | null;
    at?: Date;
  }): Promise<{ version: EffectiveProductVersion; quote: Quote }> {
    const version = await this.getEffectiveVersion(input.productCode, input.at);
    return { version, quote: this.buildQuote(version, input) };
  }

  /** Re-quotes against a pinned version — used when revisiting an application. */
  async quoteForVersion(input: {
    versionId: string;
    amount: string;
    termMonths: number;
    riskGrade?: string | null;
    collateralValue?: string | null;
  }): Promise<{ version: EffectiveProductVersion; quote: Quote }> {
    const version = await this.products.findVersionById(input.versionId);
    if (!version) {
      throw new NotFoundException({
        code: ApiErrorCode.PRODUCT_NOT_FOUND,
        message: 'The product terms for this application could not be found.',
      });
    }
    return { version, quote: this.buildQuote(version, input) };
  }

  /** Validates without computing a schedule, for live feedback in the wizard. */
  async validateRequest(input: {
    productCode: string;
    amount: string;
    termMonths: number;
  }): Promise<{ valid: boolean; errors: { field: string; code: string; message: string }[] }> {
    const version = await this.getEffectiveVersion(input.productCode);
    return validateQuoteRequest(version.terms, {
      amount: Money.of(input.amount, version.terms.currency),
      termMonths: input.termMonths,
    });
  }

  private buildQuote(
    version: EffectiveProductVersion,
    input: {
      amount: string;
      termMonths: number;
      riskGrade?: string | null;
      collateralValue?: string | null;
      at?: Date;
    },
  ): Quote {
    const currency = version.terms.currency;
    return quote(version.terms, {
      amount: Money.of(input.amount, currency),
      termMonths: input.termMonths,
      riskGrade: input.riskGrade ?? null,
      collateralValue: input.collateralValue ? Money.of(input.collateralValue, currency) : null,
      quotedAt: input.at,
    });
  }
}
