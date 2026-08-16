import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiErrorCode, ApplicationStatus } from '@los/shared';
import { ProductCatalogueService } from '@los/loan-products';
import { assertTransition } from '@los/loan-applications';
// Conscious, documented debt: the assessment write spans four aggregates in
// one transaction, and the port surface for that is deferred until the
// approvals context grows. See the class doc comment.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';
import { assessAffordability, type AffordabilityResult } from '../domain/affordability';
import { decide, DECISION_ENGINE_VERSION, type DecisionResult } from '../domain/decision';

/**
 * Credit assessment and decisioning.
 *
 * Orchestrates: load the customer's financial picture → compute affordability →
 * assemble facts → run the deterministic rule engine → persist the assessment
 * and the decision record → move the application and, on approval, open the
 * approval chain.
 *
 * This service touches Prisma directly rather than through a port. That is a
 * conscious debt, noted here rather than hidden: the assessment write spans
 * four aggregates (assessment, decision, status, approval request) in one
 * transaction, and the port surface for that is worth designing once the
 * approvals context grows — not worth blocking Phase 2 on. The lint exemption
 * is scoped to this file alone.
 */
@Injectable()
export class AssessmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: ProductCatalogueService,
  ) {}

  /**
   * Runs a full assessment on a submitted application.
   *
   * The application is walked SUBMITTED → KYC_REVIEW → DOCUMENT_REVIEW →
   * CREDIT_ASSESSMENT with a history row per hop — the state machine permits no
   * shortcut, and the trail must show every station even when one person drives
   * the whole pipeline. Dedicated review queues can later own the middle hops
   * without the trail changing shape.
   */
  async assess(applicationId: string, actor: { staffId: string; correlationId?: string | null }) {
    const application = await this.prisma.loanApplication.findUnique({
      where: { id: applicationId },
      include: {
        parties: {
          include: {
            customer: {
              include: { employments: true, incomes: true, liabilities: true },
            },
          },
        },
      },
    });

    if (!application) {
      throw new NotFoundException({
        code: ApiErrorCode.APPLICATION_NOT_FOUND,
        message: 'Application not found.',
      });
    }

    const primary = application.parties.find((party) => party.role === 'PRIMARY_BORROWER');
    if (!primary) {
      throw new ConflictException({
        code: ApiErrorCode.APPLICATION_VALIDATION_ERROR,
        message: 'This application has no primary borrower.',
      });
    }

    // --- KYC gate --------------------------------------------------------------
    // A hard, deterministic floor beneath the configurable rules: no verified
    // identity, no automated decision. This cannot be configured away, because
    // every configurable rule assumes the person the facts describe is real.
    const customer = primary.customer;
    if (customer.kycStatus !== 'VERIFIED') {
      throw new UnprocessableEntityException({
        code: ApiErrorCode.KYC_NOT_VERIFIED,
        message: 'Identity verification must be completed before credit assessment.',
      });
    }

    // --- Advance to CREDIT_ASSESSMENT -----------------------------------------
    let status = application.status as ApplicationStatus;
    const path: ApplicationStatus[] = [];
    while (status !== ApplicationStatus.CREDIT_ASSESSMENT) {
      const next =
        status === ApplicationStatus.SUBMITTED
          ? ApplicationStatus.KYC_REVIEW
          : status === ApplicationStatus.KYC_REVIEW
            ? ApplicationStatus.DOCUMENT_REVIEW
            : status === ApplicationStatus.DOCUMENT_REVIEW
              ? ApplicationStatus.CREDIT_ASSESSMENT
              : null;

      if (!next) {
        throw new ConflictException({
          code: ApiErrorCode.INVALID_STATUS_TRANSITION,
          message: `An application in ${status} cannot be assessed.`,
        });
      }
      assertTransition(status, next);
      path.push(next);
      status = next;
    }

    // --- Quote the pinned version ----------------------------------------------
    const { version, quote } = await this.catalogue.quoteForVersion({
      versionId: application.productVersionId,
      amount: String(application.requestedAmount),
      termMonths: application.requestedTermMonths,
    });

    // --- Affordability -----------------------------------------------------------
    const currency = version.terms.currency;
    const affordability = assessAffordability({
      currency,
      incomes: customer.incomes
        .filter((income) => income.deletedAt === null)
        .map((income) => ({
          type: String(income.type),
          frequency: String(income.frequency) as never,
          grossAmount: String(income.grossAmount),
          deductionsAmount: String(income.deductionsAmount),
          isVerified: income.isVerified,
        })),
      liabilities: customer.liabilities
        .filter((liability) => liability.deletedAt === null)
        .map((liability) => ({
          type: String(liability.type),
          monthlyPayment: String(liability.monthlyPayment),
          isIncludedInDti: liability.isIncludedInDti,
        })),
      proposedInstalment: quote.instalment,
      maxDebtToIncomeRatio: version.thresholds.maxDebtToIncomeRatio,
    });

    // --- Facts -------------------------------------------------------------------
    const currentEmployment = customer.employments.find((employment) => employment.isCurrent);
    const now = new Date();
    const facts = {
      applicantAge: yearsBetween(customer.dateOfBirth, now),
      ageAtMaturity: yearsBetween(
        customer.dateOfBirth,
        addMonths(now, application.requestedTermMonths),
      ),
      civilStatus: String(customer.civilStatus),
      kycVerified: true,
      employmentType: currentEmployment ? String(currentEmployment.employmentType) : null,
      employmentMonths: currentEmployment
        ? monthsBetween(currentEmployment.startDate, now)
        : null,
      recognisedMonthlyIncome: affordability.recognisedMonthlyIncome.toString(),
      debtToIncomeRatio: affordability.debtToIncomeRatio,
      disposableIncome: affordability.disposableIncome.toString(),
      requestedAmount: String(application.requestedAmount),
      requestedTermMonths: application.requestedTermMonths,
      // Bureau integration is Phase 5; the fact is absent rather than invented,
      // and any rule that needs it fails closed to REFER — visible in the trace.
    };

    // --- Decide ------------------------------------------------------------------
    const decision = decide(
      version.eligibilityRules.map((rule) => ({
        code: rule.code,
        name: rule.name,
        expression: rule.expression,
        effect: rule.effect,
        failureMessage: rule.failureMessage,
        priority: rule.priority,
      })),
      facts,
    );

    // --- Persist everything in one transaction -----------------------------------
    const targetStatus = this.statusFor(decision);

    const result = await this.prisma.transaction(async (tx) => {
      const previous = await tx.creditAssessment.findFirst({
        where: { applicationId },
        orderBy: { sequenceNumber: 'desc' },
        select: { sequenceNumber: true },
      });

      const assessment = await tx.creditAssessment.create({
        data: {
          applicationId,
          sequenceNumber: (previous?.sequenceNumber ?? 0) + 1,
          grossMonthlyIncome: affordability.grossMonthlyIncome.toString(),
          recognisedMonthlyIncome: affordability.recognisedMonthlyIncome.toString(),
          statutoryDeductions: affordability.statutoryDeductions.toString(),
          netMonthlyIncome: affordability.netMonthlyIncome.toString(),
          existingMonthlyObligations: affordability.existingMonthlyObligations.toString(),
          proposedInstalment: affordability.proposedInstalment.toString(),
          totalMonthlyObligations: affordability.totalMonthlyObligations.toString(),
          disposableIncome: affordability.disposableIncome.toString(),
          debtToIncomeRatio: affordability.debtToIncomeRatio,
          currency,
          affordableInstalment: affordability.maxAffordableInstalment.toString(),
          inputSnapshot: { facts, incomeBreakdown: affordability.incomeBreakdown } as never,
          calculatedBy: actor.staffId,
          engineVersion: DECISION_ENGINE_VERSION,
        },
      });

      await tx.decisionRecord.create({
        data: {
          applicationId,
          creditAssessmentId: assessment.id,
          outcome: decision.outcome,
          source: 'AUTOMATED_POLICY',
          reasonCode: decision.reasonCode,
          reasonText: decision.reasonText,
          productVersionId: application.productVersionId,
          engineVersion: decision.engineVersion,
          rulesEvaluated: decision.rulesEvaluated as never,
          inputSnapshot: facts as never,
          outputSnapshot: {
            outcome: decision.outcome,
            reasonCode: decision.reasonCode,
            conditionCodes: decision.conditionCodes,
          } as never,
          decidedBySystem: DECISION_ENGINE_VERSION,
          correlationId: actor.correlationId ?? null,
        },
      });

      // Walk the status machine, one history row per hop.
      let from = application.status as ApplicationStatus;
      for (const to of [...path, targetStatus]) {
        await tx.loanApplication.update({
          where: { id: applicationId },
          data: { status: to, ...(to === 'REJECTED' && { decidedAt: now }) },
        });
        await tx.applicationStatusHistory.create({
          data: {
            applicationId,
            fromStatus: from,
            toStatus: to,
            actorStaffId: actor.staffId,
            actorSystem: to === targetStatus ? DECISION_ENGINE_VERSION : null,
            reason:
              to === targetStatus
                ? `Automated decision: ${decision.outcome}${decision.reasonCode ? ` (${decision.reasonCode})` : ''}`
                : 'Assessment pipeline.',
            correlationId: actor.correlationId ?? null,
          },
        });
        from = to;
      }

      // On approval, open the maker-checker chain from the seeded matrix.
      if (decision.outcome === 'APPROVE') {
        const tier = await tx.approvalMatrix.findFirst({
          where: {
            isActive: true,
            currency,
            minAmount: { lte: application.requestedAmount },
            OR: [{ maxAmount: null }, { maxAmount: { gte: application.requestedAmount } }],
          },
          orderBy: { minAmount: 'desc' },
        });

        if (!tier) {
          // No configured authority covers this amount. Failing loudly here is
          // the whole point of the matrix being configuration: an uncovered
          // band is a policy gap, not something to approve around.
          throw new ConflictException({
            code: ApiErrorCode.INSUFFICIENT_APPROVAL_AUTHORITY,
            message: 'No approval authority is configured for this amount.',
          });
        }

        await tx.approvalRequest.create({
          data: {
            applicationId,
            stepNumber: tier.stepNumber,
            requiredRoleCode: tier.requiredRoleCode,
            matrixCode: tier.code,
            requiredApprovals: tier.requiredApprovals,
            amountAtRequest: application.requestedAmount,
            currency,
            dueAt: tier.escalationHours
              ? new Date(now.getTime() + tier.escalationHours * 3_600_000)
              : null,
          },
        });
      }

      return { assessment, decision };
    });

    return {
      applicationId,
      status: targetStatus,
      assessment: this.presentAffordability(affordability),
      decision: this.presentDecision(result.decision),
    };
  }

  /**
   * The credit picture as it was *recorded*, not as it would be computed now.
   *
   * A detail screen must show the decision that was actually made — the inputs
   * it saw, the rules it evaluated, the engine that ran. Re-running the
   * assessment to render a page would show today's answer beside yesterday's
   * status, and the two would disagree the moment a product version or a
   * customer's income changed. That disagreement is exactly what an auditor is
   * looking for, so it must never be manufactured by the UI.
   *
   * Every assessment and every decision is returned, newest first: a re-assessed
   * application has more than one, and which came first is part of the record.
   */
  async recordedFor(applicationId: string) {
    const [assessments, decisions] = await Promise.all([
      this.prisma.creditAssessment.findMany({
        where: { applicationId },
        orderBy: { sequenceNumber: 'desc' },
      }),
      this.prisma.decisionRecord.findMany({
        where: { applicationId },
        orderBy: { decidedAt: 'desc' },
      }),
    ]);

    return {
      assessments: assessments.map((row) => ({
        id: row.id,
        sequenceNumber: row.sequenceNumber,
        currency: row.currency,
        grossMonthlyIncome: String(row.grossMonthlyIncome),
        recognisedMonthlyIncome: String(row.recognisedMonthlyIncome),
        netMonthlyIncome: String(row.netMonthlyIncome),
        existingMonthlyObligations: String(row.existingMonthlyObligations),
        proposedInstalment: String(row.proposedInstalment),
        totalMonthlyObligations: String(row.totalMonthlyObligations),
        disposableIncome: String(row.disposableIncome),
        debtToIncomeRatio: String(row.debtToIncomeRatio),
        loanToValueRatio: row.loanToValueRatio ? String(row.loanToValueRatio) : null,
        affordableInstalment: row.affordableInstalment ? String(row.affordableInstalment) : null,
        internalScore: row.internalScore,
        bureauScore: row.bureauScore,
        riskGrade: row.riskGrade,
        engineVersion: row.engineVersion,
        calculatedAt: row.calculatedAt.toISOString(),
      })),
      decisions: decisions.map((row) => ({
        id: row.id,
        outcome: row.outcome,
        source: row.source,
        reasonCode: row.reasonCode,
        reasonText: row.reasonText,
        engineVersion: row.engineVersion,
        // The rule trace as stored. Rendering it is the whole point of an
        // explainable decision: "declined" without the failing rule is not a
        // reason anyone can act on or appeal.
        rules: (row.rulesEvaluated ?? []) as {
          code: string;
          effect: string;
          passed: boolean;
          failureMessage?: string | null;
        }[],
        decidedAt: row.decidedAt.toISOString(),
        decidedByStaffId: row.decidedByStaffId,
        decidedBySystem: row.decidedBySystem,
        productVersionId: row.productVersionId,
      })),
    };
  }

  private statusFor(decision: DecisionResult): ApplicationStatus {
    switch (decision.outcome) {
      case 'APPROVE':
        return ApplicationStatus.PENDING_APPROVAL;
      case 'CONDITIONAL_APPROVAL':
        return ApplicationStatus.PENDING_APPROVAL;
      case 'REFER':
        return ApplicationStatus.MANUAL_REVIEW;
      case 'DECLINE':
        return ApplicationStatus.REJECTED;
    }
  }

  private presentAffordability(result: AffordabilityResult) {
    return {
      currency: result.currency,
      grossMonthlyIncome: result.grossMonthlyIncome.toString(),
      recognisedMonthlyIncome: result.recognisedMonthlyIncome.toString(),
      netMonthlyIncome: result.netMonthlyIncome.toString(),
      existingMonthlyObligations: result.existingMonthlyObligations.toString(),
      proposedInstalment: result.proposedInstalment.toString(),
      disposableIncome: result.disposableIncome.toString(),
      debtToIncomeRatio: result.debtToIncomeRatio,
      withinDtiLimit: result.withinDtiLimit,
      maxAffordableInstalment: result.maxAffordableInstalment.toString(),
    };
  }

  private presentDecision(decision: DecisionResult) {
    return {
      outcome: decision.outcome,
      reasonCode: decision.reasonCode,
      reasonText: decision.reasonText,
      engineVersion: decision.engineVersion,
      rules: decision.rulesEvaluated.map((rule) => ({
        code: rule.code,
        effect: rule.effect,
        passed: rule.passed,
        message: rule.failureMessage,
      })),
    };
  }
}

function yearsBetween(from: Date, to: Date): number {
  let years = to.getUTCFullYear() - from.getUTCFullYear();
  const monthDelta = to.getUTCMonth() - from.getUTCMonth();
  if (monthDelta < 0 || (monthDelta === 0 && to.getUTCDate() < from.getUTCDate())) years -= 1;
  return Math.max(0, years);
}

function monthsBetween(from: Date, to: Date): number {
  return Math.max(
    0,
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth()),
  );
}

function addMonths(from: Date, months: number): Date {
  const result = new Date(from.getTime());
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}
