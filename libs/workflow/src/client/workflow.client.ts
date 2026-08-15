import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Client, Connection, WorkflowNotFoundError } from '@temporalio/client';
import type { ProcessCoordinator } from '@los/shared';
import type { OriginationStage, OriginationWorkflowInput } from '../workflows/origination.workflow';

export interface TemporalOptions {
  address: string;
  namespace: string;
  taskQueue: string;
}

/**
 * Starts and signals origination workflows.
 *
 * Every method here tolerates Temporal being unavailable. That is deliberate:
 * an application must still be submittable, approvable and payable when the
 * workflow engine is down. The workflow *coordinates* the process; it is not the
 * system of record, and PostgreSQL remains authoritative. Coupling submission to
 * Temporal's health would turn a workflow outage into an origination outage.
 */
@Injectable()
export class WorkflowClient implements ProcessCoordinator, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowClient.name);
  private connection: Connection | null = null;
  private client: Client | null = null;

  constructor(private readonly options: TemporalOptions) {}

  async onModuleInit(): Promise<void> {
    try {
      this.connection = await Connection.connect({ address: this.options.address });
      this.client = new Client({
        connection: this.connection,
        namespace: this.options.namespace,
      });
      this.logger.log(`Connected to Temporal at ${this.options.address}`);
    } catch (error) {
      this.logger.warn(
        `Temporal unavailable at ${this.options.address}; origination will proceed without ` +
          `durable orchestration. ${String(error)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.connection?.close();
  }

  get available(): boolean {
    return this.client !== null;
  }

  /**
   * Starts the workflow for a submitted application.
   *
   * The workflow id is the application id. That makes starts idempotent at the
   * Temporal level: a retried submission cannot spawn a second workflow for one
   * application, because Temporal rejects a duplicate id for a running
   * execution — which is exactly the guarantee wanted, and cheaper than
   * implementing it again here.
   */
  async beginOrigination(input: {
    applicationId: string;
    applicationNumber: string;
    initiatedByStaffId: string;
    correlationId: string | null;
  }): Promise<string | null> {
    if (!this.client) return null;

    const args: OriginationWorkflowInput = {
      applicationId: input.applicationId,
      applicationNumber: input.applicationNumber,
      submittedByStaffId: input.initiatedByStaffId,
      correlationId: input.correlationId,
    };

    try {
      const handle = await this.client.workflow.start('originationWorkflow', {
        taskQueue: this.options.taskQueue,
        workflowId: `origination-${input.applicationId}`,
        args: [args],
        // A workflow that has not finished in a year is not going to; this stops
        // abandoned executions accumulating forever.
        workflowExecutionTimeout: '365 days',
      });
      this.logger.log(`Started origination workflow ${handle.workflowId}`);
      return handle.workflowId;
    } catch (error) {
      // Already running is success, not failure: the process this call intended
      // to guarantee is underway.
      if (String(error).includes('already started')) {
        return `origination-${input.applicationId}`;
      }
      this.logger.error(`Could not start origination workflow: ${String(error)}`);
      return null;
    }
  }

  // --- ProcessCoordinator ---------------------------------------------------
  // Each maps a domain fact onto the signal the workflow waits for. The
  // vocabulary translation lives here so no bounded context learns Temporal's.

  async identityVerified(applicationId: string): Promise<void> {
    await this.signal(applicationId, 'kycVerified');
  }

  async approvalCompleted(applicationId: string, outcome: 'APPROVED' | 'REJECTED'): Promise<void> {
    await this.signal(applicationId, 'approvalRecorded', { decision: outcome });
  }

  async offerAccepted(applicationId: string): Promise<void> {
    await this.signal(applicationId, 'offerAccepted');
  }

  async applicationCancelled(applicationId: string, reason: string): Promise<void> {
    await this.signal(applicationId, 'cancelled', { reason });
  }

  /** Sends a signal, tolerating a workflow that has already completed. */
  private async signal(applicationId: string, signal: string, ...args: unknown[]): Promise<boolean> {
    if (!this.client) return false;

    try {
      const handle = this.client.workflow.getHandle(`origination-${applicationId}`);
      await handle.signal(signal, ...args);
      return true;
    } catch (error) {
      if (error instanceof WorkflowNotFoundError) {
        // The workflow finished or never started. The database action that
        // triggered this signal has already committed, so this is worth a note
        // and nothing more.
        this.logger.debug(`No running workflow for ${applicationId}; signal ${signal} skipped.`);
        return false;
      }
      this.logger.warn(`Signal ${signal} failed for ${applicationId}: ${String(error)}`);
      return false;
    }
  }

  /** Asks a running workflow which stage it is in. */
  async stage(applicationId: string): Promise<OriginationStage | null> {
    if (!this.client) return null;

    try {
      const handle = this.client.workflow.getHandle(`origination-${applicationId}`);
      return await handle.query<OriginationStage>('stage');
    } catch {
      return null;
    }
  }
}
