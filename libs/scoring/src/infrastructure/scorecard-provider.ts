import { Injectable } from '@nestjs/common';
import { SCORECARD_NAME, SCORECARD_VERSION, scoreWithScorecard } from '../domain/scorecard';
import type { ScoringProvider, ScoringRequest, ScoringResult } from '../domain/scoring-provider';

/**
 * The in-process scorecard, as a provider.
 *
 * Thin on purpose: all the model is in `scoreWithScorecard`, which is pure and
 * testable without a container. What this adds is the port's shape and a
 * `Promise`, because the interface has to accommodate a scorer that is a network
 * call away — the whole reason it is a port.
 *
 * There is deliberately no caching. The scorecard is arithmetic on eight
 * numbers; a cache would add a second thing that can be stale and save nothing
 * measurable. A remote implementation may well want one, which is its business.
 */
@Injectable()
export class ScorecardProvider implements ScoringProvider {
  readonly name = SCORECARD_NAME;
  readonly version = SCORECARD_VERSION;

  async score(request: ScoringRequest): Promise<ScoringResult> {
    return scoreWithScorecard(request.features);
  }
}
