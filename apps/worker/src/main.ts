import 'reflect-metadata';
import 'dotenv/config';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NativeConnection, Worker } from '@temporalio/worker';
import { PrismaService } from '@los/database';
import { AssessmentService } from '@los/credit';
import { createOriginationActivities } from '@los/workflow';
import { CollectionsService, ServicingJobsService } from '@los/loans';
import { startServicingScheduler } from './app/servicing-scheduler';
import { WorkerModule } from './app/worker.module';

/**
 * Temporal worker.
 *
 * A separate deployable from the API on purpose. The two scale on different
 * axes — the API on request volume, the worker on how much origination work is
 * in flight — and a worker that is busy replaying a thousand histories must not
 * be able to slow down a customer's page load.
 *
 * Activities are built from the Nest container so they share the API's services
 * exactly: the same AssessmentService, the same Prisma client, the same
 * configuration. A parallel implementation for the worker is how the two drift
 * until an assessment run from a workflow produces a different answer from one
 * run through the API.
 */
async function bootstrap(): Promise<void> {
  const logger = new Logger('Worker');

  // A standalone Nest context: dependency injection and lifecycle without an
  // HTTP listener, which the worker has no use for.
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: ['error', 'warn', 'log'],
  });

  const prisma = app.get(PrismaService);
  const assessments = app.get(AssessmentService);
  const servicing = app.get(ServicingJobsService);
  const collections = app.get(CollectionsService);

  const address = process.env['TEMPORAL_ADDRESS'] ?? 'localhost:7233';
  const namespace = process.env['TEMPORAL_NAMESPACE'] ?? 'default';
  const taskQueue = process.env['TEMPORAL_TASK_QUEUE'] ?? 'los-origination';

  // Outside the worker's own output directory, which webpack cleans on every
  // rebuild. Overridable so a container image can place it anywhere.
  const workflowBundlePath =
    process.env['WORKFLOW_BUNDLE_PATH'] ??
    join(__dirname, '..', '..', 'workflows', 'workflow-bundle.js');

  const connection = await NativeConnection.connect({ address });

  const worker = await Worker.create({
    connection,
    namespace,
    taskQueue,
    // A bundle produced by Temporal's own bundler at build time
    // (tools/build-workflow-bundle.mjs), not a webpack artefact: Temporal
    // re-bundles whatever it is given, and a webpack bundle's exports are
    // invisible to it.
    //
    // Workflows run in an isolated sandbox with no access to the file system,
    // the network, or this process's globals — which is what makes their
    // determinism enforceable rather than merely requested.
    workflowBundle: { codePath: workflowBundlePath },
    activities: createOriginationActivities({ prisma, assessments }),
  });

  logger.log(`Worker polling ${taskQueue} at ${address} (namespace ${namespace})`);

  // Shut down cleanly so in-flight activities finish rather than being killed
  // mid-transaction during a deploy.
  // Started alongside the Temporal worker rather than as its own deployable:
  // it is the same background process, the same database connection, and the
  // same shutdown path.
  const scheduler = startServicingScheduler(servicing, collections, {
    hourUtc: Number(process.env['SERVICING_RUN_HOUR_UTC'] ?? 18),
  });

  const shutdown = async (): Promise<void> => {
    logger.log('Shutting down worker...');
    scheduler.stop();
    worker.shutdown();
    await app.close();
    await connection.close();
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  await worker.run();
}

bootstrap().catch((error: unknown) => {
  // eslint-disable-next-line no-console
  console.error('Worker failed to start:', error);
  process.exit(1);
});
