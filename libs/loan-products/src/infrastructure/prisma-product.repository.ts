import { Injectable } from '@nestjs/common';
import { PrismaService } from '@los/database';
import type { CurrencyCode, InterestMethod, LoanProductCategory, RepaymentFrequency } from '@los/shared';
import type {
  EffectiveProductVersion,
  ProductRepository,
  ProductSummary,
} from '../domain/ports';

/**
 * Prisma implementation of the product catalogue port.
 *
 * The only place in this bounded context that knows the database exists.
 * Everything it returns is a plain domain shape — Decimal columns become
 * strings, not `Prisma.Decimal` — so the ORM's types do not leak upward into
 * the pricing logic and force it to depend on Prisma to compile.
 */
@Injectable()
export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listActiveProducts(): Promise<ProductSummary[]> {
    const products = await this.prisma.loanProduct.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    return products.map((product) => ({
      id: product.id,
      code: product.code,
      name: product.name,
      category: product.category as LoanProductCategory,
      description: product.description,
      sortOrder: product.sortOrder,
    }));
  }

  async findProductByCode(productCode: string): Promise<ProductSummary | null> {
    const product = await this.prisma.loanProduct.findFirst({
      where: { code: productCode, deletedAt: null },
    });

    return product
      ? {
          id: product.id,
          code: product.code,
          name: product.name,
          category: product.category as LoanProductCategory,
          description: product.description,
          sortOrder: product.sortOrder,
        }
      : null;
  }

  async findEffectiveVersion(productCode: string, at: Date): Promise<EffectiveProductVersion | null> {
    const version = await this.prisma.loanProductVersion.findFirst({
      where: {
        status: 'ACTIVE',
        effectiveFrom: { lte: at },
        // Open-ended versions have a null end date.
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
        product: { code: productCode, isActive: true, deletedAt: null },
      },
      include: {
        product: true,
        fees: { orderBy: { sortOrder: 'asc' } },
        documentRequirements: { orderBy: { sortOrder: 'asc' } },
        eligibilityRules: {
          where: { isActive: true },
          // Deterministic ordering matters: decisions must be reproducible, and
          // that includes the order failure reasons were recorded in.
          orderBy: [{ priority: 'asc' }, { code: 'asc' }],
        },
      },
      // The database guarantees at most one ACTIVE version overlaps a given
      // instant (an exclusion constraint — see ADR-0004), so this ordering is a
      // determinism belt-and-braces rather than a tie-break that matters.
      orderBy: { effectiveFrom: 'desc' },
    });

    return version ? this.toDomain(version) : null;
  }

  async findVersionById(versionId: string): Promise<EffectiveProductVersion | null> {
    const version = await this.prisma.loanProductVersion.findUnique({
      where: { id: versionId },
      include: {
        product: true,
        fees: { orderBy: { sortOrder: 'asc' } },
        documentRequirements: { orderBy: { sortOrder: 'asc' } },
        eligibilityRules: {
          where: { isActive: true },
          // Deterministic ordering matters: decisions must be reproducible, and
          // that includes the order failure reasons were recorded in.
          orderBy: [{ priority: 'asc' }, { code: 'asc' }],
        },
      },
    });

    return version ? this.toDomain(version) : null;
  }

  private toDomain(row: unknown): EffectiveProductVersion {
    // Prisma's generated types are structural here; the cast keeps this adapter
    // readable without dragging generated types into the domain signatures.
    const version = row as unknown as {
      id: string;
      versionNumber: number;
      currency: string;
      minAmount: unknown;
      maxAmount: unknown;
      amountStep: unknown;
      minTermMonths: number;
      maxTermMonths: number;
      allowedTermMonths: number[];
      interestMethod: string;
      repaymentFrequency: string;
      baseAnnualRate: unknown;
      riskPricingAdjustments: unknown;
      firstPaymentOffsetDays: number;
      minAge: number;
      maxAgeAtMaturity: number;
      minMonthlyGrossIncome: unknown;
      minEmploymentMonths: number;
      minBusinessYears: number | null;
      maxDebtToIncomeRatio: unknown;
      maxLoanToValueRatio: unknown;
      minCreditScore: number | null;
      requiresCollateral: boolean;
      requiresGuarantor: boolean;
      allowsCoBorrower: boolean;
      maxCoBorrowers: number;
      allowsTrancheDisbursement: boolean;
      disburseToDealer: boolean;
      product: {
        id: string;
        code: string;
        name: string;
        category: string;
        description: string | null;
        sortOrder: number;
      };
      fees: Record<string, unknown>[];
      documentRequirements: Record<string, unknown>[];
      eligibilityRules: Record<string, unknown>[];
    };

    const text = (value: unknown): string => (value == null ? '0' : String(value));
    const optionalText = (value: unknown): string | null => (value == null ? null : String(value));

    return {
      versionId: version.id,
      versionNumber: version.versionNumber,
      product: {
        id: version.product.id,
        code: version.product.code,
        name: version.product.name,
        category: version.product.category as LoanProductCategory,
        description: version.product.description,
        sortOrder: version.product.sortOrder,
      },
      terms: {
        currency: version.currency as CurrencyCode,
        minAmount: text(version.minAmount),
        maxAmount: text(version.maxAmount),
        amountStep: optionalText(version.amountStep),
        minTermMonths: version.minTermMonths,
        maxTermMonths: version.maxTermMonths,
        allowedTermMonths: version.allowedTermMonths,
        interestMethod: version.interestMethod as InterestMethod,
        repaymentFrequency: version.repaymentFrequency as RepaymentFrequency,
        baseAnnualRate: text(version.baseAnnualRate),
        riskPricingAdjustments:
          (version.riskPricingAdjustments as Record<string, number> | null) ?? null,
        firstPaymentOffsetDays: version.firstPaymentOffsetDays,
        fees: version.fees.map((fee) => ({
          id: String(fee['id']),
          type: String(fee['type']),
          name: String(fee['name']),
          calculation: fee['calculation'] as never,
          timing: fee['timing'] as never,
          amount: optionalText(fee['amount']),
          rate: optionalText(fee['rate']),
          minAmount: optionalText(fee['minAmount']),
          maxAmount: optionalText(fee['maxAmount']),
          tiers: (fee['tiers'] as never) ?? null,
          isOptional: Boolean(fee['isOptional']),
        })),
      },
      thresholds: {
        minAge: version.minAge,
        maxAgeAtMaturity: version.maxAgeAtMaturity,
        minMonthlyGrossIncome: text(version.minMonthlyGrossIncome),
        minEmploymentMonths: version.minEmploymentMonths,
        minBusinessYears: version.minBusinessYears,
        maxDebtToIncomeRatio: text(version.maxDebtToIncomeRatio),
        maxLoanToValueRatio: optionalText(version.maxLoanToValueRatio),
        minCreditScore: version.minCreditScore,
      },
      structure: {
        requiresCollateral: version.requiresCollateral,
        requiresGuarantor: version.requiresGuarantor,
        allowsCoBorrower: version.allowsCoBorrower,
        maxCoBorrowers: version.maxCoBorrowers,
        allowsTrancheDisbursement: version.allowsTrancheDisbursement,
        disburseToDealer: version.disburseToDealer,
      },
      documentRequirements: version.documentRequirements.map((requirement) => ({
        id: String(requirement['id']),
        documentType: String(requirement['documentType']),
        name: String(requirement['name']),
        description: (requirement['description'] as string | null) ?? null,
        isMandatory: Boolean(requirement['isMandatory']),
        appliesToPartyRole: (requirement['appliesToPartyRole'] as string | null) ?? null,
        conditionExpression: requirement['conditionExpression'] ?? null,
        maxAgeDays: (requirement['maxAgeDays'] as number | null) ?? null,
        minCount: Number(requirement['minCount'] ?? 1),
        sortOrder: Number(requirement['sortOrder'] ?? 0),
      })),
      eligibilityRules: version.eligibilityRules.map((rule) => ({
        code: String(rule['code']),
        name: String(rule['name']),
        description: (rule['description'] as string | null) ?? null,
        expression: rule['expression'],
        effect: String(rule['effect']),
        failureMessage: String(rule['failureMessage']),
        priority: Number(rule['priority'] ?? 100),
      })),
    };
  }
}
