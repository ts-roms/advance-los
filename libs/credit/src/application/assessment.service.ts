import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiErrorCode, ApplicationStatus } from '@los/shared';
import { ProductCatalogueService } from '@los/loan-products';
import { assertTransition } from '@los/loan-applications';
import { SCORING_PROVIDER } from '@los/scoring';
import type { ScoringFeatures, ScoringProvider, ScoringResult } from '@los/scoring';
import {
  applyAdvisoryOverlay,
  AdvisoryEffect,
  type AdvisoryOutcome,
} from '../domain/advisory';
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
  private readonly logger = new Logger(AssessmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: ProductCatalogueService,
    private readonly config: ConfigService,
    /**
     * Null when no scorer is configured, which is a supported production
     * setup rather than a fault (ADR-0006). `@Optional` additionally keeps this
     * service constructible in a test that does not register the module at all.
     */
    @Optional()
    @Inject(SCORING_PROVIDER)
    private readonly scorer: ScoringProvider | null = null,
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

    // --- Score ---------------------------------------------------------------
    // Before the rules, because the model contributes to the picture; never
    // *instead of* them. A failure here is absorbed — see `runScorer`.
    // Assembled once and kept, because the exact features scored are stored
    // alongside the score. An explanation that cannot say what it was looking at
    // explains nothing.
    const scoringFeatures: ScoringFeatures = {
      applicantAge: facts.applicantAge,
      employmentType: facts.employmentType,
      employmentMonths: facts.employmentMonths,
      recognisedMonthlyIncome: facts.recognisedMonthlyIncome,
      debtToIncomeRatio: facts.debtToIncomeRatio,
      disposableIncome: facts.disposableIncome,
      proposedInstalment: quote.instalment.toString(),
      requestedAmount: facts.requestedAmount,
      requestedTermMonths: facts.requestedTermMonths,
      productCode: version.product.code,
      currency,
    };

    const scoring = await this.runScorer(scoringFeatures);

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

    // The model gets its say only here, and only in one direction. The rule
    // engine above has already run to completion on facts that do not include
    // the score, so the policy outcome is exactly what it would have been with
    // no model at all — which is what makes the recorded disagreement between
    // the two meaningful (ADR-0006).
    const advisory = applyAdvisoryOverlay(
      decision,
      scoring
        ? {
            modelName: scoring.modelName,
            modelVersion: scoring.modelVersion,
            score: scoring.score,
            recommendation: scoring.recommendation,
            calibrated: scoring.calibrated,
          }
        : null,
    );

    // --- Persist everything in one transaction -----------------------------------
    const targetStatus = this.statusFor(advisory.outcome);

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

          // The model's contribution, stored rather than recomputed. A screen
          // rendering this must show what the model said *at the time*: a
          // retrained or re-versioned model would otherwise silently restate
          // history, which is the failure ADR-0006 exists to prevent.
          modelName: scoring?.modelName ?? null,
          modelVersion: scoring?.modelVersion ?? null,
          modelScore: scoring?.score ?? null,
          modelExplanation: scoring
            ? ({
                recommendation: scoring.recommendation,
                baseline: scoring.baseline,
                attributions: scoring.attributions,
                // Lets "the same inputs give the same score" be checked from
                // this row alone, without reconstructing the inputs.
                inputHash: scoring.inputHash,
                calibrated: scoring.calibrated,
                features: scoringFeatures,
              } as never)
            : undefined,
        },
      });

      await tx.decisionRecord.create({
        data: {
          applicationId,
          creditAssessmentId: assessment.id,
          // The outcome after the advisory overlay, which is the outcome the
          // application actually took.
          outcome: advisory.outcome,
          source: 'AUTOMATED_POLICY',
          reasonCode: advisory.reasonCode ?? decision.reasonCode,
          reasonText: advisory.reasonText ?? decision.reasonText,
          productVersionId: application.productVersionId,
          engineVersion: decision.engineVersion,
          rulesEvaluated: decision.rulesEvaluated as never,
          inputSnapshot: facts as never,
          outputSnapshot: {
            // Both outcomes, always. Where they differ, that disagreement is
            // the record of a model changing what happened to a file; where
            // they agree, it is the dataset that says whether the model is
            // ready for more responsibility (ADR-0006).
            policyOutcome: decision.outcome,
            outcome: advisory.outcome,
            advisoryEffect: advisory.effect,
            modelRecommendation: scoring?.recommendation ?? null,
            modelScore: scoring?.score ?? null,
            modelName: scoring?.modelName ?? null,
            modelVersion: scoring?.modelVersion ?? null,
            reasonCode: advisory.reasonCode ?? decision.reasonCode,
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
                ? advisory.effect === AdvisoryEffect.REFERRED
                  ? // Named explicitly in the trail. "Referred" with no cause
                    // sends whoever reads it looking for a failing rule that
                    // does not exist.
                    `Policy outcome ${decision.outcome}, referred by ${scoring?.modelName} ${scoring?.modelVersion}.`
                  : `Automated decision: ${advisory.outcome}${decision.reasonCode ? ` (${decision.reasonCode})` : ''}`
                : 'Assessment pipeline.',
            correlationId: actor.correlationId ?? null,
          },
        });
        from = to;
      }

      // On approval, open the maker-checker chain from the seeded matrix.
      // Keyed on the outcome *after* the overlay: a file the model referred is
      // going to a human, and opening an approval chain for it would put it in
      // two queues at once.
      if (advisory.outcome === 'APPROVE') {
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
      decision: this.presentDecision(result.decision, advisory),
      advisory: scoring
        ? {
            modelName: scoring.modelName,
            modelVersion: scoring.modelVersion,
            score: scoring.score,
            recommendation: scoring.recommendation,
            calibrated: scoring.calibrated,
            effect: advisory.effect,
          }
        : null,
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

        // Read back exactly as stored, never recomputed. Re-scoring to render a
        // page would show a retrained model's opinion beside a decision the
        // previous version made, and the two would silently disagree — which is
        // the specific thing ADR-0006 is written to prevent.
        model: row.modelName
          ? {
              name: row.modelName,
              version: row.modelVersion,
              score: row.modelScore ? String(row.modelScore) : null,
              explanation: row.modelExplanation as {
                recommendation?: string;
                baseline?: string;
                attributions?: {
                  feature: string;
                  value: string | number | null;
                  contribution: string;
                  direction: string;
                }[];
                inputHash?: string;
                calibrated?: boolean;
              } | null,
            }
          : null,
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

  /**
   * Runs the configured scorer, or returns null.
   *
   * **Never throws.** A recommendation is advisory, so a scorer that is
   * unavailable, slow or broken must cost the applicant nothing but the
   * recommendation itself — ADR-0006 requires that origination degrades to
   * policy-only rather than failing. Every path out of here that is not a score
   * is a warning in the log and a null to the caller.
   *
   * The timeout is enforced here rather than trusted to the implementation: an
   * in-process scorer cannot hang, but the port exists precisely so that one day
   * this is a network call, and a caller that only starts enforcing a deadline
   * once it needs one never does.
   */
  private async runScorer(features: ScoringFeatures): Promise<ScoringResult | null> {
    if (!this.scorer) return null;

    const timeoutMs = this.config.get<number>('SCORING_TIMEOUT_MS') ?? 2_000;

    try {
      return await Promise.race([
        this.scorer.score({ features }),
        new Promise<null>((resolve) => {
          const timer = setTimeout(() => resolve(null), timeoutMs);
          // Node keeps the process alive for a pending timer; a request that
          // resolved from the scorer first should not hold the event loop open
          // for the remainder of the timeout.
          timer.unref?.();
        }),
      ]);
    } catch (error) {
      this.logger.warn(
        `Scoring failed; continuing on policy alone. ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private statusFor(outcome: DecisionResult['outcome']): ApplicationStatus {
    switch (outcome) {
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

  private presentDecision(decision: DecisionResult, advisory: AdvisoryOutcome) {
    return {
      outcome: advisory.outcome,
      /** What the rules alone concluded, before the model was consulted. */
      policyOutcome: decision.outcome,
      advisoryEffect: advisory.effect,
      reasonCode: advisory.reasonCode ?? decision.reasonCode,
      reasonText: advisory.reasonText ?? decision.reasonText,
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
