import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { bundleWorkflowCode } from '@temporalio/worker';

/**
 * Pre-builds the Temporal workflow bundle.
 *
 * Temporal bundles workflow code itself, into a sandbox with a restricted
 * module graph. Feeding it a webpack bundle does not work — it re-bundles the
 * output and cannot find the exports, which surfaces at runtime as
 * "no such function is exported by the workflow bundle" rather than at build
 * time.
 *
 * So the workflow bundle is produced here, by Temporal's own bundler, from the
 * deterministic entry point. The worker then loads the finished artefact and
 * needs no access to source at runtime — which is what makes a slim production
 * container possible.
 *
 * Run with: node tools/build-workflow-bundle.mjs
 */
const entry = resolve('libs/workflow/src/workflows/index.ts');
// Deliberately NOT inside dist/apps/worker: the worker's webpack build runs
// with `clean: true` and wipes that directory, so `nx serve worker` deleted this
// bundle on every rebuild and the worker died with ENOENT for a file that had
// just been written.
const output = resolve('dist/workflows/workflow-bundle.js');

console.log(`Bundling workflows from ${entry}`);

const { code } = await bundleWorkflowCode({
  workflowsPath: entry,
  // Resolved against the workspace tsconfig so the '@los/*' path aliases the
  // workflow uses are understood.
  workflowInterceptorModules: [],
});

await mkdir(dirname(output), { recursive: true });
await writeFile(output, code, 'utf8');

console.log(`Wrote ${output} (${(code.length / 1024).toFixed(0)} KB)`);
