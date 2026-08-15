import {
  condition,
  defineQuery,
  defineSignal,
  proxyActivities,
  setHandler,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import type { Duration } from '@temporalio/common';
import type { OriginationActivities } from '../activities/origination.activities';

/**
 * Origination workflow.
 *
 * This is the durable spine of an application's life after submission. Temporal
 * persists every step, so the process survives a worker crash, a deployment, or
 * a three-day wait for an approver — none of which a `setTimeout` in a Node
 * process does.
 *
 * **Determinism.** Workflow code is replayed from history on every recovery, so
 * it must produce identical decisions each time. That means: no `Date.now()`, no
 * `Math.random()`, no database calls, no `fetch`. Every side effect goes through
 * an activity; every wait goes through `sleep` or `condition`, which Temporal
 * records. The lint config bans the non-deterministic globals in this folder so
 * the rule is enforced rather than remembered.
 *
 * **Why the human steps are signals rather than polling.** An approver may act
 * in ten minutes or in three days. Polling the database on a timer would burn
 * queries and still add latency; a signal wakes the workflow the moment the
 * approval is recorded, and Temporal holds the workflow at zero cost until then.
 */

export interface OriginationWorkflowInput {
  applicationId: string;
  applicationNumber: string;
  /** Who submitted, carried into the activities for attribution. */
  submittedByStaffId: string;
  correlationId: string | null;
}

export type OriginationStage =
  | 'AWAITING_KYC'
  | 'ASSESSING'
  | 'AWAITING_APPROVAL'
  | 'AWAITING_OFFER_ACCEPTANCE'
  | 'COMPLETED_APPROVED'
  | 'COMPLETED_REJECTED'
  | 'COMPLETED_REFERRED'
  | 'COMPLETED_EXPIRED'
  | 'COMPLETED_CANCELLED';

export interface OriginationWorkflowResult {
  applicationId: string;
  stage: OriginationStage;
  decisionOutcome: string | null;
}

// --- Signals ---------------------------------------------------------------

/** Compliance recorded KYC verification. */
export const kycVerifiedSignal = defineSignal('kycVerified');

/** An approver acted; the argument is their decision. */
export const approvalRecordedSignal = defineSignal<[{ decision: 'APPROVED' | 'REJECTED' }]>(
  'approvalRecorded',
);

/** The customer accepted the offer. */
export const offerAcceptedSignal = defineSignal('offerAccepted');

/** The application was withdrawn. Handled at every wait. */
export const cancelledSignal = defineSignal<[{ reason: string }]>('cancelled');

// --- Queries ---------------------------------------------------------------

/** Lets staff tooling ask a running workflow where it is, without a database hit. */
export const stageQuery = defineQuery<OriginationStage>('stage');

// --- Activity proxies ------------------------------------------------------

const {
  loadApplicationState,
  runAssessment,
  markOfferExpired,
  recordWorkflowStage,
} = proxyActivities<OriginationActivities>({
  startToCloseTimeout: '2 minutes',
  retry: {
    initialInterval: '2 seconds',
    backoffCoefficient: 2,
    maximumAttempts: 5,
    // A business rejection is a permanent outcome, not a transient failure.
    // Retrying it five times would delay the customer's answer and fill the
    // history with identical failures; the workflow handles it as a result.
    nonRetryableErrorTypes: ['ApplicationStateError'],
  },
});

// --- Durations -------------------------------------------------------------

/**
 * How long an approver has before the workflow gives up waiting.
 *
 * The workflow does not escalate on its own — escalation is an approval-matrix
 * concern with its own audit trail. What it does is stop waiting, so a forgotten
 * file becomes a referred one rather than an immortal workflow.
 */
const APPROVAL_TIMEOUT: Duration = '14 days';

/** How long an approved offer stands before it lapses. */
const OFFER_VALIDITY: Duration = '14 days';

/** How long to wait for KYC before referring the file to a human. */
const KYC_TIMEOUT: Duration = '30 days';

export async function originationWorkflow(
  input: OriginationWorkflowInput,
): Promise<OriginationWorkflowResult> {
  let stage: OriginationStage = 'AWAITING_KYC';
  let kycVerified = false;
  let approval: 'APPROVED' | 'REJECTED' | null = null;
  let offerAccepted = false;
  let cancellation: string | null = null;
  let decisionOutcome: string | null = null;

  setHandler(stageQuery, () => stage);
  setHandler(kycVerifiedSignal, () => {
    kycVerified = true;
  });
  setHandler(approvalRecordedSignal, (event) => {
    approval = event.decision;
  });
  setHandler(offerAcceptedSignal, () => {
    offerAccepted = true;
  });
  setHandler(cancelledSignal, (event) => {
    cancellation = event.reason;
  });

  const finish = async (final: OriginationStage): Promise<OriginationWorkflowResult> => {
    stage = final;
    await recordWorkflowStage({
      applicationId: input.applicationId,
      stage: final,
      workflowId: workflowInfo().workflowId,
      runId: workflowInfo().runId,
    });
    return { applicationId: input.applicationId, stage: final, decisionOutcome };
  };

  // --- Stage 1: identity verification --------------------------------------
  // The current state is loaded rather than assumed: a workflow may be started
  // for an application whose KYC was already completed, and waiting for a signal
  // that will never arrive would strand it.
  const initial = await loadApplicationState({
    applicationId: input.applicationId,
    workflowId: workflowInfo().workflowId,
    runId: workflowInfo().runId,
  });
  kycVerified = initial.kycVerified;

  if (!kycVerified) {
    const verified = await condition(
      () => kycVerified || cancellation !== null,
      KYC_TIMEOUT,
    );
    if (cancellation !== null) return finish('COMPLETED_CANCELLED');
    // `condition` resolves false on timeout. An unverified customer after thirty
    // days is a human problem, not a failure — the file goes to manual review.
    if (!verified) return finish('COMPLETED_REFERRED');
  }

  // --- Stage 2: assessment and the automated decision ----------------------
  stage = 'ASSESSING';
  const assessment = await runAssessment({
    applicationId: input.applicationId,
    staffId: input.submittedByStaffId,
    correlationId: input.correlationId,
  });
  decisionOutcome = assessment.outcome;

  if (assessment.outcome === 'DECLINE') return finish('COMPLETED_REJECTED');
  if (assessment.outcome === 'REFER') return finish('COMPLETED_REFERRED');

  // --- Stage 3: maker-checker approval -------------------------------------
  stage = 'AWAITING_APPROVAL';
  const acted = await condition(
    () => approval !== null || cancellation !== null,
    APPROVAL_TIMEOUT,
  );

  if (cancellation !== null) return finish('COMPLETED_CANCELLED');
  if (!acted) return finish('COMPLETED_REFERRED');
  if (approval === 'REJECTED') return finish('COMPLETED_REJECTED');

  // --- Stage 4: the offer --------------------------------------------------
  stage = 'AWAITING_OFFER_ACCEPTANCE';

  // Raced against the validity timer rather than awaited in sequence: whichever
  // happens first decides, and Temporal keeps the timer across restarts.
  const accepted = await condition(
    () => offerAccepted || cancellation !== null,
    OFFER_VALIDITY,
  );

  if (cancellation !== null) return finish('COMPLETED_CANCELLED');

  if (!accepted) {
    await markOfferExpired({ applicationId: input.applicationId });
    return finish('COMPLETED_EXPIRED');
  }

  return finish('COMPLETED_APPROVED');
}

/**
 * A deliberately small helper kept for readability in tests.
 *
 * Exported so a replay test can assert the workflow's own `sleep` usage is the
 * only source of time — any direct clock read would break determinism.
 */
export async function pause(duration: Duration): Promise<void> {
  await sleep(duration);
}
