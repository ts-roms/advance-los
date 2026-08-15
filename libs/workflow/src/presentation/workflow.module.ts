import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PROCESS_COORDINATOR } from '@los/shared';
import { WorkflowClient } from '../client/workflow.client';

/**
 * Provides the Temporal client to the application.
 *
 * Global because origination, approvals and disbursement all signal workflows,
 * and threading the client through each module's imports communicates nothing.
 */
@Global()
@Module({
  providers: [
    {
      provide: WorkflowClient,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new WorkflowClient({
          address: config.get<string>('TEMPORAL_ADDRESS') ?? 'localhost:7233',
          namespace: config.get<string>('TEMPORAL_NAMESPACE') ?? 'default',
          taskQueue: config.get<string>('TEMPORAL_TASK_QUEUE') ?? 'los-origination',
        }),
    },
    // Bound to the port so bounded contexts inject the interface, never this
    // class. That inversion is what keeps orchestration out of their dependency
    // graphs — see ProcessCoordinator for the cycle it resolved.
    { provide: PROCESS_COORDINATOR, useExisting: WorkflowClient },
  ],
  exports: [WorkflowClient, PROCESS_COORDINATOR],
})
export class WorkflowModule {}
