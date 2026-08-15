/**
 * The runtime entry point: activities, the client, and Nest wiring.
 *
 * Imported by the API and by the worker's host process — never from workflow
 * code, which uses `@los/workflow-defs` instead. Mixing the two is what pulls a
 * Prisma client into Temporal's deterministic sandbox and fails the worker at
 * boot.
 */
export * from './activities/origination.activities';
export * from './client/workflow.client';
export * from './presentation/workflow.module';

// Workflow *types* only — the definitions themselves must be imported from
// '@los/workflow-defs' so they are never dragged in as runtime values here.
export type {
  OriginationStage,
  OriginationWorkflowInput,
  OriginationWorkflowResult,
} from './workflows/origination.workflow';
