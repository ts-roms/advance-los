import { Logger } from '@nestjs/common';
import type { CollectionsService, ServicingJobsService } from '@los/loans';

/**
 * Runs the daily servicing pass.
 *
 * A timer, not a cron library. The run is idempotent by construction, so the
 * scheduling only has to be *approximately* right: a missed night is repaired
 * by the next run, and an extra run changes nothing. That property is what
 * makes a timer sufficient here, and it is worth more than precise scheduling —
 * a cron that fires exactly once but whose job is not idempotent is the more
 * fragile arrangement of the two.
 *
 * Safe with several replicas: the run claims its date in `servicing_run`, and
 * a unique key means only one worker wins. The losers return `skipped` and do
 * nothing, so every replica can tick on its own timer without coordination.
 */
export function startServicingScheduler(
  servicing: ServicingJobsService,
  collections: CollectionsService,
  options: { hourUtc: number; intervalMs?: number } = { hourUtc: 18 },
): { stop: () => void } {
  const logger = new Logger('ServicingScheduler');
  const intervalMs = options.intervalMs ?? 15 * 60_000;

  let lastRunDate: string | null = null;
  let running = false;

  const tick = async () => {
    // Guarded rather than assumed: a pass over a large book can outlast the
    // interval, and two overlapping runs would contend on every loan.
    if (running) return;

    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    if (lastRunDate === today || now.getUTCHours() < options.hourUtc) return;

    running = true;
    try {
      const result = await servicing.runDailyServicing(now);
      lastRunDate = today;

      if (result.skipped) {
        // Another replica claimed the date. Normal, and not worth an error.
        logger.log(`Servicing for ${today} is held by another worker.`);
        return;
      }

      // Cases open after ageing, not before: a loan is only delinquent once the
      // run has aged it, and opening a case first would open one for an account
      // that this very pass is about to find current.
      const cases = await collections.syncCases();
      if (cases.opened > 0 || cases.cured > 0) {
        logger.log(`Collections: ${cases.opened} case(s) opened, ${cases.cured} cured`);
      }

      logger.log(
        `Serviced ${result.loansExamined} loans: ${result.accrualsPosted} accruals, ` +
          `${result.penaltiesCharged} penalties, ${result.loansMarkedOverdue} newly in arrears`,
      );

      if (result.errors.length > 0) {
        // Loud, and named. A silent partial run is how a portfolio quietly
        // stops ageing.
        logger.error(
          `${result.errors.length} loan(s) could not be serviced: ` +
            result.errors.map((error) => error.loanNumber).join(', '),
        );
      }
    } catch (error) {
      // `lastRunDate` is deliberately not set, so the next tick retries rather
      // than skipping the day.
      logger.error(`Servicing run failed: ${String(error)}`);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void tick(), intervalMs);
  // Does not hold the process open on its own; the Temporal worker does that.
  timer.unref();

  logger.log(`Scheduled: checks every ${intervalMs / 60_000}m, runs after ${options.hourUtc}:00 UTC`);

  return { stop: () => clearInterval(timer) };
}
