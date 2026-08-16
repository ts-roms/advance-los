import { Module } from '@nestjs/common';
import { LoanProductsModule } from '@los/loan-products';
import { ScoringModule } from '@los/scoring';
import { AssessmentService } from './assessment.service';
import { ApprovalService } from './approval.service';

/**
 * The credit services, without any transport.
 *
 * Split from CreditModule so the Temporal worker can use AssessmentService
 * without instantiating HTTP controllers. The worker serves no requests, and
 * pulling controllers into it would drag their dependencies — guards, the
 * workflow client, request-scoped plumbing — into a process that has no use for
 * any of it, as a failed startup demonstrated.
 *
 * `ScoringModule` is imported *here* rather than left to each host to remember.
 * Assessment runs in two processes — the API on request and the worker on a
 * Temporal activity — and a scorer registered in one but not the other would
 * mean the same application got a different outcome depending on which process
 * happened to assess it. That divergence would be invisible in both.
 */
@Module({
  imports: [LoanProductsModule, ScoringModule],
  providers: [AssessmentService, ApprovalService],
  exports: [AssessmentService, ApprovalService],
})
export class CreditServicesModule {}
