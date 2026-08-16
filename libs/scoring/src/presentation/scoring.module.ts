import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SCORING_PROVIDER } from '../domain/scoring-provider';
import { ScorecardProvider } from '../infrastructure/scorecard-provider';

/**
 * Binds the credit scorer.
 *
 * `SCORING_PROVIDER` may resolve to **null**, and that is a supported
 * configuration rather than a failure — ADR-0006 requires that origination keeps
 * working with no model at all. Callers inject the token and handle null, which
 * makes "policy-only decisioning" a state the code has to acknowledge rather
 * than a silent absence.
 *
 * An unrecognised provider name fails at boot instead of falling back. A
 * deployment that believes it is scoring and is not would look identical to one
 * that is, right up until somebody asks why every file has been approved without
 * a recommendation.
 */
@Global()
@Module({
  providers: [
    ScorecardProvider,
    {
      provide: SCORING_PROVIDER,
      inject: [ConfigService, ScorecardProvider],
      useFactory: (config: ConfigService, scorecard: ScorecardProvider) => {
        const logger = new Logger('ScoringModule');
        const configured = config.get<string>('SCORING_DEFAULT_PROVIDER') ?? 'scorecard';

        if (configured === 'none') {
          logger.warn(
            'No scoring provider configured; assessments will run on deterministic policy alone.',
          );
          return null;
        }

        if (configured !== 'scorecard') {
          throw new Error(
            `Scoring provider "${configured}" is not registered. Available: "scorecard", "none".`,
          );
        }

        logger.log(`Scoring provider: ${scorecard.name} ${scorecard.version}`);
        return scorecard;
      },
    },
  ],
  exports: [SCORING_PROVIDER],
})
export class ScoringModule {}
