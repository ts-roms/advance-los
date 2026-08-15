import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CurrentUser, RequirePermissions, type AuthenticatedRequest } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';
import { ApplicationService } from '../application/application.service';
import { PROCESS_COORDINATOR, type ProcessCoordinator } from '@los/shared';
import { Inject } from '@nestjs/common';
import type { ApplicationRecord } from '../domain/ports';

const DECIMAL = /^\d{1,15}(\.\d{1,4})?$/;

export class CreateApplicationDto {
  @IsString() @MaxLength(32) productCode!: string;
  @IsString() @MaxLength(64) customerId!: string;

  @IsString()
  @Matches(DECIMAL, { message: 'requestedAmount must be a plain decimal string.' })
  requestedAmount!: string;

  @IsInt() @Min(1) @Max(600) requestedTermMonths!: number;

  @IsOptional() @IsString() @MaxLength(500) purpose?: string;
  @IsOptional() @IsString() @MaxLength(64) branchId?: string;
}

export class GrantConsentsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  consents!: string[];
}

export class UpdateApplicationDto {
  @IsOptional()
  @IsString()
  @Matches(DECIMAL, { message: 'requestedAmount must be a plain decimal string.' })
  requestedAmount?: string;

  @IsOptional() @IsInt() @Min(1) @Max(600) requestedTermMonths?: number;
  @IsOptional() @IsString() @MaxLength(500) purpose?: string;

  @IsOptional() @IsArray() @IsString({ each: true }) completedSteps?: string[];
  @IsOptional() @IsString() @MaxLength(64) currentStep?: string;
}

@ApiTags('Applications')
@Controller({ path: 'applications', version: '1' })
export class ApplicationsController {
  constructor(
    private readonly applications: ApplicationService,
    @Inject(PROCESS_COORDINATOR) private readonly coordinator: ProcessCoordinator,
  ) {}

  @Post()
  @RequirePermissions(PERMISSIONS.APPLICATION_CREATE)
  @ApiOperation({
    summary: 'Start a draft application.',
    description:
      'Validates the amount and term against the product before writing anything, and pins the ' +
      'effective product version onto the application so a later version cannot re-price it.',
  })
  async create(@Body() body: CreateApplicationDto, @CurrentUser() staff: AuthSubject) {
    const view = await this.applications.createDraft({
      productCode: body.productCode,
      customerId: body.customerId,
      requestedAmount: body.requestedAmount,
      requestedTermMonths: body.requestedTermMonths,
      purpose: body.purpose ?? null,
      // Falls back to the officer's own branch, which is the common case and
      // keeps branch-scoped visibility working without the client supplying it.
      branchId: body.branchId ?? staff.branchId,
      channel: 'BRANCH',
      createdByStaffId: staff.staffId,
    });

    return this.present(view);
  }

  // Declared before @Get(':id'): Nest matches routes in declaration order, so
  // placing this after the parameterised route makes 'consent-documents' parse
  // as an application id and the endpoint unreachable — a bug that surfaced as
  // a 404-shaped 500 the first time the flow was driven end to end.
  @Get('consent-documents')
  @RequirePermissions(PERMISSIONS.APPLICATION_READ)
  @ApiOperation({
    summary: 'The consent documents in force.',
    description:
      'Returns the exact versioned text a consent must be captured against. The UI presents ' +
      'this text; the consent row stores its version and hash.',
  })
  consentDocuments() {
    return { items: this.applications.consentDocuments() };
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.APPLICATION_READ)
  @ApiOperation({ summary: 'Get an application with its wizard state and readiness.' })
  async getOne(@Param('id') id: string) {
    return this.present(await this.applications.get(id));
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.APPLICATION_UPDATE)
  @ApiOperation({
    summary: 'Save wizard progress.',
    description: 'Only a draft may be edited; anything further along is rejected with a conflict.',
  })
  async update(@Param('id') id: string, @Body() body: UpdateApplicationDto) {
    return this.present(await this.applications.saveDraft(id, body));
  }

  @Post(':id/consents')
  @RequirePermissions(PERMISSIONS.APPLICATION_UPDATE)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Record customer consent.',
    description:
      'Appends consent rows carrying the version and hash of the text presented. The consent ' +
      'table is append-only at the database layer; withdrawal is a new row, never an edit.',
  })
  async grantConsents(
    @Param('id') id: string,
    @Body() body: GrantConsentsDto,
    @Req() request: AuthenticatedRequest & { ip?: string; headers?: Record<string, unknown> },
  ) {
    return this.applications.grantConsents(id, {
      consentTypes: body.consents,
      ipAddress: request.ip ?? null,
      userAgent: (request.headers?.['user-agent'] as string | undefined) ?? null,
      channel: 'STAFF_PORTAL',
    });
  }

  @Post(':id/submit')
  @RequirePermissions(PERMISSIONS.APPLICATION_SUBMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Submit for assessment.',
    description:
      'Readiness is assessed against persisted state, never against what the client claims is ' +
      'complete. Every blocker is returned at once.',
  })
  async submit(
    @Param('id') id: string,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
  ) {
    const result = await this.applications.submit(id, {
      staffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });

    // Started after the submission has committed, never inside its transaction.
    // A workflow started first would reference an application that a rollback
    // then erased; and the client tolerates Temporal being down, so a workflow
    // outage cannot block a customer from submitting.
    const workflowId = await this.coordinator.beginOrigination({
      applicationId: result.application.id,
      applicationNumber: result.application.applicationNumber,
      initiatedByStaffId: staff.staffId,
      correlationId: request.correlationId ?? null,
    });

    return {
      workflowId,
      id: result.application.id,
      applicationNumber: result.application.applicationNumber,
      status: result.application.status,
      submittedAt: result.application.submittedAt?.toISOString() ?? null,
    };
  }

  private present(view: {
    application: ApplicationRecord;
    product: { code: string; name: string; category: string };
    steps: { step: { id: string; label: string }; state: string; navigable: boolean }[];
    readiness: { ready: boolean; issues: { code: string; message: string; stepId?: string }[] };
    editable: boolean;
  }) {
    return {
      id: view.application.id,
      applicationNumber: view.application.applicationNumber,
      status: view.application.status,
      editable: view.editable,
      product: view.product,
      // Pinned version, returned so a client can show which terms apply.
      productVersionId: view.application.productVersionId,
      requestedAmount: view.application.requestedAmount,
      requestedTermMonths: view.application.requestedTermMonths,
      currency: view.application.currency,
      purpose: view.application.purpose,
      completedSteps: view.application.completedSteps,
      currentStep: view.application.currentStep,
      createdAt: view.application.createdAt.toISOString(),
      submittedAt: view.application.submittedAt?.toISOString() ?? null,
      steps: view.steps.map((entry) => ({
        id: entry.step.id,
        label: entry.step.label,
        state: entry.state,
        navigable: entry.navigable,
      })),
      readiness: {
        ready: view.readiness.ready,
        issues: view.readiness.issues,
      },
    };
  }
}
