import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, RequirePermissions, type AuthenticatedRequest } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';
import { PROCESS_COORDINATOR, type ProcessCoordinator } from '@los/shared';
import { Inject } from '@nestjs/common';
import { AssessmentService } from '../application/assessment.service';
import { ApprovalService } from '../application/approval.service';


export class ApprovalActionDto {
  @IsIn(['APPROVE', 'REJECT'])
  decision!: 'APPROVE' | 'REJECT';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

@ApiTags('Credit')
@Controller({ path: 'applications/:id', version: '1' })
export class CreditController {
  constructor(
    private readonly assessments: AssessmentService,
    private readonly approvals: ApprovalService,
    @Inject(PROCESS_COORDINATOR) private readonly coordinator: ProcessCoordinator,
  ) {}

  @Post('assess')
  @RequirePermissions(PERMISSIONS.CREDIT_ASSESS, PERMISSIONS.CREDIT_DECIDE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Run credit assessment and the automated decision.',
    description:
      'Computes affordability from the customer profile, evaluates the pinned product ' +
      'version’s eligibility rules, and records an immutable CreditAssessment and ' +
      'DecisionRecord. APPROVE opens the maker-checker approval chain; REFER routes to ' +
      'manual review; DECLINE closes the application with every failed rule recorded.',
  })
  async assess(
    @Param('id') id: string,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.assessments.assess(id, {
      staffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });
  }

  @Get('assessment')
  // CREDIT_READ, not CREDIT_ASSESS: reading what was decided is not the act of
  // deciding. Gating it on the assessment permission would hide a decision from
  // the credit manager who may override it and from the auditor whose whole job
  // is to read it.
  @RequirePermissions(PERMISSIONS.CREDIT_READ)
  @ApiOperation({
    summary: 'The recorded credit assessments and decisions.',
    description:
      'What was decided and on what basis, as stored. Never recomputed for display — a page ' +
      'showing today’s answer beside yesterday’s status would manufacture the exact ' +
      'disagreement an auditor is looking for.',
  })
  async recorded(@Param('id') id: string) {
    return this.assessments.recordedFor(id);
  }

  @Get('approvals')
  @RequirePermissions(PERMISSIONS.APPROVAL_READ)
  @ApiOperation({ summary: 'The pending approval on an application, if any.' })
  async pending(@Param('id') id: string) {
    const pending = await this.approvals.pendingFor(id);
    return { pending };
  }

  @Post('approvals/act')
  @RequirePermissions(PERMISSIONS.APPROVAL_ACT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Approve or reject at the pending approval step.',
    description:
      'Maker-checker enforced per file: the creator and the assessor of an application ' +
      'cannot approve it, no one may act twice on one chain, and the amount must lie ' +
      'within the actor’s authority under the approval matrix.',
  })
  async act(
    @Param('id') id: string,
    @Body() body: ApprovalActionDto,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest & { ip?: string },
  ) {
    const result = await this.approvals.act(id, staff, {
      decision: body.decision,
      comment: body.comment ?? null,
      ipAddress: request.ip ?? null,
      correlationId: request.correlationId ?? null,
    });

    // Only a completed chain moves the workflow on; a committee tier awaiting
    // further signatures leaves it waiting, which is what the signal's absence
    // means.
    if (result.status === 'APPROVED' || result.status === 'REJECTED') {
      await this.coordinator.approvalCompleted(id, result.status);
    }

    return result;
  }
}
