import { Module } from '@nestjs/common';
import { LoanProductsModule } from '@los/loan-products';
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
 */
@Module({
  imports: [LoanProductsModule],
  providers: [AssessmentService, ApprovalService],
  exports: [AssessmentService, ApprovalService],
})
export class CreditServicesModule {}
