import { ApplicationFailure } from '@temporalio/activity';
import type { AssessmentService } from '@los/credit';
import type { PrismaService } from '@los/database';

/**
 * Activities — every side effect the origination workflow performs.
 *
 * Activities are the only place I/O is allowed. They are ordinary async
 * functions: Temporal retries them on failure, so each one must be safe to run
 * more than once. Where an activity is not naturally idempotent, it checks
 * current state first rather than assuming it is running for the first time.
 *
 * Built by a factory rather than declared as free functions so the Nest DI
 * container can supply the real services. The worker wires this up at boot; the
 * workflow only ever sees the types.
 */

export interface ApplicationState {
  status: string;
  kycVerified: boolean;
  applicationNumber: string;
}

export interface AssessmentOutcome {
  outcome: string;
  reasonCode: string | null;
}

export interface OriginationActivities {
  loadApplicationState(input: {
    applicationId: string;
    workflowId: string;
    runId: string;
  }): Promise<ApplicationState>;
  runAssessment(input: {
    applicationId: string;
    staffId: string;
    correlationId: string | null;
  }): Promise<AssessmentOutcome>;
  markOfferExpired(input: { applicationId: string }): Promise<void>;
  recordWorkflowStage(input: {
    applicationId: string;
    stage: string;
    workflowId: string;
    runId: string;
  }): Promise<void>;
}

export function createOriginationActivities(deps: {
  prisma: PrismaService;
  assessments: AssessmentService;
}): OriginationActivities {
  const { prisma, assessments } = deps;

  return {
    async loadApplicationState({ applicationId, workflowId, runId }) {
      const application = await prisma.loanApplication.findUnique({
        where: { id: applicationId },
        include: {
          parties: { where: { role: 'PRIMARY_BORROWER' }, include: { customer: true } },
        },
      });

      if (!application) {
        // Non-retryable: a missing application will not appear on the third
        // attempt, and retrying only delays the failure by half a minute.
        throw ApplicationFailure.nonRetryable(
          `Application ${applicationId} not found.`,
          'ApplicationStateError',
        );
      }

      // Stamped at the start, not at the end.
      //
      // The point of storing the handle is so staff tooling can jump from a
      // stuck file to its workflow — and a stuck workflow is precisely one that
      // never reaches its final step. Recording it only on completion would
      // leave it absent in the one case it is needed.
      await prisma.loanApplication.update({
        where: { id: applicationId },
        data: { workflowId, workflowRunId: runId },
      });

      return {
        status: String(application.status),
        applicationNumber: application.applicationNumber,
        kycVerified: application.parties[0]?.customer.kycStatus === 'VERIFIED',
      };
    },

    async runAssessment({ applicationId, staffId, correlationId }) {
      // Idempotency: assessment walks the application forward through statuses,
      // so a retry after a partial failure would find it already past
      // SUBMITTED. If a decision already exists for the current assessment
      // round, return it rather than assessing twice — a second DecisionRecord
      // for one round would make the file's history read as though credit
      // changed its mind.
      const existing = await prisma.decisionRecord.findFirst({
        where: { applicationId },
        orderBy: { decidedAt: 'desc' },
      });

      const application = await prisma.loanApplication.findUnique({
        where: { id: applicationId },
        select: { status: true },
      });

      const alreadyDecided =
        existing !== null &&
        application !== null &&
        ['PENDING_APPROVAL', 'MANUAL_REVIEW', 'REJECTED', 'APPROVED'].includes(
          String(application.status),
        );

      if (alreadyDecided) {
        return { outcome: String(existing.outcome), reasonCode: existing.reasonCode };
      }

      try {
        const result = await assessments.assess(applicationId, { staffId, correlationId });
        return {
          outcome: result.decision.outcome,
          reasonCode: result.decision.reasonCode,
        };
      } catch (error) {
        // A business refusal — KYC missing, wrong status — is a permanent
        // condition for this attempt. Marking it non-retryable lets the
        // workflow decide what to do instead of Temporal hammering it.
        const message = error instanceof Error ? error.message : String(error);
        if (/KYC|status|borrower/i.test(message)) {
          throw ApplicationFailure.nonRetryable(message, 'ApplicationStateError');
        }
        throw error;
      }
    },

    async markOfferExpired({ applicationId }) {
      // Guarded on the current status: a customer who accepted at the last
      // moment must not have their offer expired out from under them by a timer
      // that fired concurrently.
      const updated = await prisma.loanApplication.updateMany({
        where: { id: applicationId, status: { in: ['APPROVED', 'CONDITIONALLY_APPROVED'] } },
        data: { status: 'EXPIRED', closedAt: new Date() },
      });

      if (updated.count > 0) {
        await prisma.applicationStatusHistory.create({
          data: {
            applicationId,
            fromStatus: 'APPROVED',
            toStatus: 'EXPIRED',
            actorSystem: 'ORIGINATION_WORKFLOW',
            reason: 'Offer lapsed before acceptance.',
          },
        });
      }
    },

    async recordWorkflowStage({ applicationId, stage, workflowId, runId }) {
      // Stamped onto the application so staff tooling can jump from a stuck
      // file straight to its workflow, and so a completed workflow leaves a
      // trace of how it ended.
      await prisma.loanApplication.update({
        where: { id: applicationId },
        data: { workflowId, workflowRunId: runId },
      });

      await prisma.outboxEvent.create({
        data: {
          aggregateType: 'LoanApplication',
          aggregateId: applicationId,
          eventType: `OriginationWorkflow${stage}`,
          topic: 'los.origination',
          partitionKey: applicationId,
          payload: { applicationId, stage, workflowId, runId } as never,
        },
      });
    },
  };
}
