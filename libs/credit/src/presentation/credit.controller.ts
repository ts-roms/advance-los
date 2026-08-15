import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, RequirePermissions, type AuthenticatedRequest } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';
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
    return this.approvals.act(id, staff, {
      decision: body.decision,
      comment: body.comment ?? null,
      ipAddress: request.ip ?? null,
      correlationId: request.correlationId ?? null,
    });
  }
}
