/**
 * The port a bounded context uses to tell the orchestrator something happened.
 *
 * This interface exists because of a dependency cycle the boundary rules
 * caught. Contexts needed to signal running workflows, so `customer`, `credit`
 * and `loan-applications` all imported the workflow library — while the workflow
 * library imports `credit` for its activities. That is a cycle, and it also had
 * `customer` (tier 2) depending on orchestration (tier 4), inverting the
 * platform's dependency direction.
 *
 * Inverting it fixes both: contexts depend on this interface, which lives at the
 * bottom of the graph and knows nothing about Temporal. The composition root
 * binds it to the real client. A context announces a fact; whether anything is
 * orchestrating is not its concern.
 *
 * Deliberately free of Temporal vocabulary — no workflow ids, no run ids, no
 * signal names. If the engine is replaced, the contexts do not change.
 */
export interface ProcessCoordinator {
  /**
   * Begins coordination of an application's post-submission process.
   *
   * Returns a handle for correlation, or null when no orchestrator is
   * available. Null is a supported outcome, not an error: the process must
   * remain workable by hand when the engine is down.
   */
  beginOrigination(input: {
    applicationId: string;
    applicationNumber: string;
    initiatedByStaffId: string;
    correlationId: string | null;
  }): Promise<string | null>;

  /** Identity verification completed for an application's borrower. */
  identityVerified(applicationId: string): Promise<void>;

  /** An approval chain reached a terminal outcome. */
  approvalCompleted(applicationId: string, outcome: 'APPROVED' | 'REJECTED'): Promise<void>;

  /** The customer accepted the offer. */
  offerAccepted(applicationId: string): Promise<void>;

  /** The application was withdrawn. */
  applicationCancelled(applicationId: string, reason: string): Promise<void>;
}

/** Injection token. */
export const PROCESS_COORDINATOR = Symbol('ProcessCoordinator');

/**
 * A coordinator that does nothing, successfully.
 *
 * Bound when no orchestration engine is configured. Origination then works
 * exactly as before — statuses move, decisions are recorded, approvals hold —
 * it simply is not durably coordinated. That is a legitimate deployment, and it
 * keeps the contexts free of null checks.
 */
export const NOOP_PROCESS_COORDINATOR: ProcessCoordinator = {
  async beginOrigination() {
    return null;
  },
  async identityVerified() {
    /* nothing to coordinate */
  },
  async approvalCompleted() {
    /* nothing to coordinate */
  },
  async offerAccepted() {
    /* nothing to coordinate */
  },
  async applicationCancelled() {
    /* nothing to coordinate */
  },
};
