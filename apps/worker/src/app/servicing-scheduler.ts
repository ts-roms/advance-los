import { Logger } from '@nestjs/common';
import type { ServicingJobsService } from '@los/loans';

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
 * For multiple worker replicas this needs a lock, or the pass needs to move to
 * a Temporal Schedule so exactly one execution runs. Two replicas today would
 * both run it, and while the guards mean neither would double-charge, they
 * would race on the same rows. Called out here rather than left to be
 * discovered.
 */
export function startServicingScheduler(
  servicing: ServicingJobsService,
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
