/**
 * The deterministic entry point.
 *
 * Everything reachable from here is bundled into Temporal's workflow sandbox,
 * which forbids `fs`, `crypto`, `path`, database clients and the Temporal client
 * itself — any of them would break replay determinism.
 *
 * So this file exports workflow definitions and their signal/query handles, and
 * nothing else. Activity *types* travel via `import type`, which erases at
 * compile time. The runtime side of the library lives behind `@los/workflow`.
 */
export * from './origination.workflow';
