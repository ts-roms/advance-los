import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ApiErrorCode } from '@los/shared';
// Product configuration is a write across version, fees and document
// requirements in one transaction — the same documented debt as the other
// write-heavy services, and for the same reason.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';

/** Fields a draft version may change. Everything else is structural. */
export interface VersionDraftInput {
  minAmount?: string;
  maxAmount?: string;
  amountStep?: string;
  minTermMonths?: number;
  maxTermMonths?: number;
  allowedTermMonths?: number[];
  baseAnnualRate?: string;
  minAge?: number;
  maxAgeAtMaturity?: number;
  minMonthlyGrossIncome?: string;
  minEmploymentMonths?: number;
  maxDebtToIncomeRatio?: string;
  maxLoanToValueRatio?: string | null;
  minCreditScore?: number | null;
  requiresCollateral?: boolean;
  requiresGuarantor?: boolean;
  allowsCoBorrower?: boolean;
  maxCoBorrowers?: number;
  firstPaymentOffsetDays?: number;
  gracePeriodDays?: number;
  latePenaltyRate?: string | null;
  latePenaltyGraceDays?: number;
  changeReason?: string;
}

/**
 * Configuring the product catalogue.
 *
 * One rule shapes everything here: **a version in force is never edited.** An
 * application pins the version it was quoted under (ADR-0004), so editing a
 * live version would silently rewrite the terms of files already decided under
 * it — and there would be no record that the terms had moved.
 *
 * So a change is a *new* version: drafted from the current one, edited freely
 * while DRAFT, and published by someone other than its author. The maker-checker
 * is in the permission set (`PRODUCT_UPDATE` versus `PRODUCT_APPROVE`) and
 * enforced again here, because pricing and eligibility are the terms every
 * future loan is written on.
 */
@Injectable()
export class ProductAdminService {
  private readonly logger = new Logger(ProductAdminService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Every product with its versions, including inactive ones. */
  async listAll() {
    const products = await this.prisma.loanProduct.findMany({
      orderBy: { sortOrder: 'asc' },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
    });

    const now = new Date();

    return products.map((product) => ({
      id: product.id,
      code: product.code,
      name: product.name,
      category: product.category,
      description: product.description,
      isActive: product.isActive,
      versions: product.versions.map((version) => ({
        id: version.id,
        versionNumber: version.versionNumber,
        status: version.status,
        effectiveFrom: version.effectiveFrom.toISOString(),
        effectiveTo: version.effectiveTo?.toISOString() ?? null,
        // Computed rather than stored: "in force" is a function of the clock,
        // and a stored flag would be wrong for exactly as long as nobody ran
        // the job that maintains it.
        isInForce:
          version.status === 'ACTIVE' &&
          version.effectiveFrom <= now &&
          (version.effectiveTo === null || version.effectiveTo > now),
        baseAnnualRate: String(version.baseAnnualRate),
        minAmount: String(version.minAmount),
        maxAmount: String(version.maxAmount),
        changeReason: version.changeReason,
        approvedAt: version.approvedAt?.toISOString() ?? null,
      })),
    }));
  }

  async getVersion(versionId: string) {
    const version = await this.prisma.loanProductVersion.findUnique({
      where: { id: versionId },
      include: {
        product: true,
        fees: { orderBy: { sortOrder: 'asc' } },
        documentRequirements: { orderBy: { sortOrder: 'asc' } },
        eligibilityRules: { orderBy: { priority: 'asc' } },
      },
    });

    if (!version) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product version not found.',
      });
    }

    return {
      id: version.id,
      versionNumber: version.versionNumber,
      status: version.status,
      // Only a draft is editable, and the client is told rather than left to
      // infer it from the status string.
      editable: version.status === 'DRAFT',
      product: {
        id: version.product.id,
        code: version.product.code,
        name: version.product.name,
        category: version.product.category,
      },
      effectiveFrom: version.effectiveFrom.toISOString(),
      effectiveTo: version.effectiveTo?.toISOString() ?? null,
      currency: version.currency,
      amount: {
        min: String(version.minAmount),
        max: String(version.maxAmount),
        step: String(version.amountStep),
      },
      term: {
        minMonths: version.minTermMonths,
        maxMonths: version.maxTermMonths,
        allowedMonths: version.allowedTermMonths,
      },
      pricing: {
        interestMethod: version.interestMethod,
        repaymentFrequency: version.repaymentFrequency,
        dayCountConvention: version.dayCountConvention,
        baseAnnualRate: String(version.baseAnnualRate),
      },
      thresholds: {
        minAge: version.minAge,
        maxAgeAtMaturity: version.maxAgeAtMaturity,
        minMonthlyGrossIncome: String(version.minMonthlyGrossIncome),
        minEmploymentMonths: version.minEmploymentMonths,
        maxDebtToIncomeRatio: String(version.maxDebtToIncomeRatio),
        maxLoanToValueRatio: version.maxLoanToValueRatio
          ? String(version.maxLoanToValueRatio)
          : null,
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
      repayment: {
        firstPaymentOffsetDays: version.firstPaymentOffsetDays,
        gracePeriodDays: version.gracePeriodDays,
        allowsEarlySettlement: version.allowsEarlySettlement,
        latePenaltyRate: version.latePenaltyRate ? String(version.latePenaltyRate) : null,
        latePenaltyGraceDays: version.latePenaltyGraceDays,
      },
      fees: version.fees.map((fee) => ({
        id: fee.id,
        type: fee.type,
        name: fee.name,
        calculation: fee.calculation,
        timing: fee.timing,
        amount: fee.amount ? String(fee.amount) : null,
        rate: fee.rate ? String(fee.rate) : null,
      })),
      documentRequirements: version.documentRequirements.map((requirement) => ({
        id: requirement.id,
        documentType: requirement.documentType,
        name: requirement.name,
        isMandatory: requirement.isMandatory,
        minCount: requirement.minCount,
      })),
      eligibilityRules: version.eligibilityRules.map((rule) => ({
        code: rule.code,
        name: rule.name,
        effect: rule.effect,
        failureMessage: rule.failureMessage,
        priority: rule.priority,
        expression: rule.expression,
      })),
      changeReason: version.changeReason,
      createdByStaffId: version.createdByStaffId,
      approvedByStaffId: version.approvedByStaffId,
      approvedAt: version.approvedAt?.toISOString() ?? null,
    };
  }

  /**
   * Starts a new draft, copied from the product's latest version.
   *
   * Copying rather than starting blank: a product's configuration is dozens of
   * fields, and re-entering all of them to change a rate is how an unrelated
   * threshold gets typed wrong. Fees, document requirements and eligibility
   * rules are copied too — a version without them is not the same product.
   */
  async draftFrom(productCode: string, staffId: string) {
    const product = await this.prisma.loanProduct.findUnique({
      where: { code: productCode },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
    });

    if (!product) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: `No product with code ${productCode}.`,
      });
    }

    const source = product.versions[0];
    if (!source) {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: 'This product has no version to draft from.',
      });
    }

    if (source.status === 'DRAFT' || source.status === 'PENDING_APPROVAL') {
      // One open draft at a time. Two drafts of the same product invite
      // publishing the older one over the newer without noticing.
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message:
          `Version ${source.versionNumber} is already ` +
          `${source.status.toLowerCase().replace(/_/g, ' ')}. Publish or discard it first.`,
      });
    }

    const draftId = await this.prisma.transaction(async (tx) => {
      const [fees, requirements, rules] = await Promise.all([
        tx.productFee.findMany({ where: { productVersionId: source.id } }),
        tx.productDocumentRequirement.findMany({ where: { productVersionId: source.id } }),
        tx.productEligibilityRule.findMany({ where: { productVersionId: source.id } }),
      ]);

      // Every field listed explicitly rather than spread. Spreading a row into
      // a create copies whatever columns exist at the time — including the ones
      // that must not be carried (identity, timestamps, approval) — and a
      // column added later would start being copied silently.
      const draft = await tx.loanProductVersion.create({
        data: {
          productId: source.productId,
          versionNumber: source.versionNumber + 1,
          status: 'DRAFT',
          // A draft is not in force. Publishing sets the real date; carrying the
          // source's would back-date the new terms to when the old ones started.
          effectiveFrom: new Date(),
          effectiveTo: null,
          currency: source.currency,
          minAmount: source.minAmount,
          maxAmount: source.maxAmount,
          amountStep: source.amountStep,
          minTermMonths: source.minTermMonths,
          maxTermMonths: source.maxTermMonths,
          allowedTermMonths: source.allowedTermMonths,
          interestMethod: source.interestMethod,
          repaymentFrequency: source.repaymentFrequency,
          dayCountConvention: source.dayCountConvention,
          baseAnnualRate: source.baseAnnualRate,
          minAnnualRate: source.minAnnualRate,
          maxAnnualRate: source.maxAnnualRate,
          minAge: source.minAge,
          maxAgeAtMaturity: source.maxAgeAtMaturity,
          minMonthlyGrossIncome: source.minMonthlyGrossIncome,
          minEmploymentMonths: source.minEmploymentMonths,
          minBusinessYears: source.minBusinessYears,
          maxDebtToIncomeRatio: source.maxDebtToIncomeRatio,
          maxLoanToValueRatio: source.maxLoanToValueRatio,
          minCreditScore: source.minCreditScore,
          requiresCollateral: source.requiresCollateral,
          requiresGuarantor: source.requiresGuarantor,
          allowsCoBorrower: source.allowsCoBorrower,
          maxCoBorrowers: source.maxCoBorrowers,
          excludedNationalities: source.excludedNationalities,
          allowsTrancheDisbursement: source.allowsTrancheDisbursement,
          disburseToDealer: source.disburseToDealer,
          firstPaymentOffsetDays: source.firstPaymentOffsetDays,
          gracePeriodDays: source.gracePeriodDays,
          allowsEarlySettlement: source.allowsEarlySettlement,
          latePenaltyRate: source.latePenaltyRate,
          latePenaltyGraceDays: source.latePenaltyGraceDays,
          prepaymentPenaltyRate: source.prepaymentPenaltyRate,
          createdByStaffId: staffId,
          changeReason: null,
        },
      });

      await Promise.all([
        tx.productFee.createMany({
          data: fees.map((fee) => ({
            productVersionId: draft.id,
            type: fee.type,
            name: fee.name,
            calculation: fee.calculation,
            timing: fee.timing,
            amount: fee.amount,
            rate: fee.rate,
            minAmount: fee.minAmount,
            maxAmount: fee.maxAmount,
            isRefundable: fee.isRefundable,
            isOptional: fee.isOptional,
            sortOrder: fee.sortOrder,
          })),
        }),
        tx.productDocumentRequirement.createMany({
          data: requirements.map((requirement) => ({
            productVersionId: draft.id,
            documentType: requirement.documentType,
            name: requirement.name,
            description: requirement.description,
            isMandatory: requirement.isMandatory,
            appliesToPartyRole: requirement.appliesToPartyRole,
            conditionExpression: (requirement.conditionExpression ?? undefined) as object | undefined,
            maxAgeDays: requirement.maxAgeDays,
            minCount: requirement.minCount,
            sortOrder: requirement.sortOrder,
          })),
        }),
        tx.productEligibilityRule.createMany({
          data: rules.map((rule) => ({
            productVersionId: draft.id,
            code: rule.code,
            name: rule.name,
            description: rule.description,
            expression: rule.expression as object,
            effect: rule.effect,
            failureMessage: rule.failureMessage,
            priority: rule.priority,
            isActive: rule.isActive,
          })),
        }),
      ]);

      this.logger.log(
        `Drafted ${product.code} v${draft.versionNumber} from v${source.versionNumber}`,
      );

      // Only the id. `getVersion` reads through `this.prisma`, which is outside
      // this transaction and therefore cannot see a row that has not committed
      // — it would 404 on the version it just created.
      return draft.id;
    });

    return this.getVersion(draftId);
  }

  /**
   * Submits a draft for approval.
   *
   * The step exists because the schema models it, and because it is the point
   * at which the drafter stops being able to change the terms. Without it, a
   * draft could be edited between the approver reading it and activating it.
   */
  async submitForApproval(versionId: string, staffId: string) {
    const version = await this.prisma.loanProductVersion.findUnique({ where: { id: versionId } });

    if (!version) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product version not found.',
      });
    }

    if (version.status !== 'DRAFT') {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: `Version ${version.versionNumber} is ${version.status.toLowerCase().replace(/_/g, ' ')}.`,
      });
    }

    await this.prisma.loanProductVersion.update({
      where: { id: versionId },
      data: { status: 'PENDING_APPROVAL', createdByStaffId: version.createdByStaffId ?? staffId },
    });

    return this.getVersion(versionId);
  }

  /** Edits a draft. Refuses anything else. */
  async updateDraft(versionId: string, input: VersionDraftInput) {
    const version = await this.prisma.loanProductVersion.findUnique({ where: { id: versionId } });

    if (!version) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product version not found.',
      });
    }

    if (version.status !== 'DRAFT') {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message:
          `Version ${version.versionNumber} is ${version.status.toLowerCase().replace(/_/g, ' ')} ` +
          'and cannot be edited. ' +
          'Draft a new version instead — applications already pin this one.',
      });
    }

    const minAmount = input.minAmount ?? String(version.minAmount);
    const maxAmount = input.maxAmount ?? String(version.maxAmount);
    const minTerm = input.minTermMonths ?? version.minTermMonths;
    const maxTerm = input.maxTermMonths ?? version.maxTermMonths;

    // Checked here rather than only in the database: an inverted range makes
    // every quote fail with a message about the *request* being out of range,
    // which sends whoever is debugging it to entirely the wrong place.
    if (Number(minAmount) > Number(maxAmount)) {
      throw new ConflictException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'The minimum amount cannot exceed the maximum.',
      });
    }

    if (minTerm > maxTerm) {
      throw new ConflictException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'The minimum term cannot exceed the maximum.',
      });
    }

    await this.prisma.loanProductVersion.update({
      where: { id: versionId },
      data: {
        ...input,
        allowedTermMonths: input.allowedTermMonths ?? undefined,
      },
    });

    return this.getVersion(versionId);
  }

  /**
   * Puts a draft into force and closes the version it replaces.
   *
   * Both halves in one transaction. A published version with the old one still
   * open means two versions are effective at once, and "the effective version"
   * becomes whichever the query happens to return first.
   */
  async publish(versionId: string, input: { staffId: string; changeReason: string; effectiveFrom?: Date }) {
    const version = await this.prisma.loanProductVersion.findUnique({
      where: { id: versionId },
      include: { product: true },
    });

    if (!version) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product version not found.',
      });
    }

    if (version.status !== 'PENDING_APPROVAL') {
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message:
          `Version ${version.versionNumber} is ${version.status.toLowerCase().replace(/_/g, ' ')}. ` +
          'A version must be submitted for approval before it can be put into force.',
      });
    }

    if (version.createdByStaffId === input.staffId) {
      // The permission set already separates drafting from approving, but a
      // person holding both roles would otherwise pass. Maker-checker is about
      // the act, not only the capability.
      throw new ConflictException({
        code: ApiErrorCode.CONFLICT,
        message: 'A product version cannot be published by the person who drafted it.',
      });
    }

    const effectiveFrom = input.effectiveFrom ?? new Date();

    await this.prisma.transaction(async (tx) => {
      await tx.loanProductVersion.updateMany({
        where: {
          productId: version.productId,
          status: 'ACTIVE',
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: effectiveFrom } }],
        },
        data: { status: 'RETIRED', effectiveTo: effectiveFrom },
      });

      await tx.loanProductVersion.update({
        where: { id: versionId },
        data: {
          status: 'ACTIVE',
          effectiveFrom,
          effectiveTo: null,
          approvedByStaffId: input.staffId,
          approvedAt: new Date(),
          changeReason: input.changeReason,
        },
      });

      this.logger.log(
        `Published ${version.product.code} v${version.versionNumber}: ${input.changeReason}`,
      );
    });

    return this.getVersion(versionId);
  }
}
