import { Module } from '@nestjs/common';
import { LoanProductsModule } from '@los/loan-products';
import { AssessmentService } from '../application/assessment.service';
import { ApprovalService } from '../application/approval.service';
import { CreditController } from './credit.controller';

@Module({
  imports: [LoanProductsModule],
  controllers: [CreditController],
  providers: [AssessmentService, ApprovalService],
  exports: [AssessmentService, ApprovalService],
})
export class CreditModule {}
