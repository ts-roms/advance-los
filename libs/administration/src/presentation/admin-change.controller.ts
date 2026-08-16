import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  CorrelationId,
  CurrentUser,
  RequireAnyPermission,
  RequirePermissions,
  type AuthenticatedRequest,
} from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';
import { AdminChangeEntity, AdminChangeOperation, ApiErrorCode } from '@los/shared';
import { AdminChangeService } from '../application/admin-change.service';
import { MANAGE_PERMISSION } from '../domain/administered-entities';

const ENTITIES = Object.values(AdminChangeEntity);
const OPERATIONS = Object.values(AdminChangeOperation);

export class RaiseChangeDto {
  @IsIn(ENTITIES) entity!: AdminChangeEntity;
  @IsIn(OPERATIONS) operation!: AdminChangeOperation;

  @IsOptional() @IsString() @MaxLength(64) targetId?: string;

  /**
   * Free-shaped on purpose.
   *
   * The five administered entities have nothing in common, and a DTO per entity
   * per operation would be ten classes duplicating rules that already live in
   * `administered-entities.ts` — where they are pure, tested, and applied again
   * at approval time. class-validator checks the envelope; the domain checks the
   * contents, and it is the only thing that decides what a valid proposal is.
   */
  @IsObject() proposed!: Record<string, unknown>;

  /**
   * Required and not defaulted, exactly as a product version's is.
   *
   * This is the only durable record of *why* somebody's access changed. An
   * approval queue where every row explains nothing is a queue that gets
   * approved without being read.
   */
  @IsString() @MinLength(8) @MaxLength(500) changeReason!: string;
}

export class UpdateChangeDto {
  @IsObject() proposed!: Record<string, unknown>;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(500) changeReason?: string;
}

export class DecideChangeDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RejectChangeDto {
  /** Mandatory. A rejection without a reason cannot be acted on by its author. */
  @IsString() @MinLength(4) @MaxLength(500) note!: string;
}

export class ChangeQueryDto {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() entity?: string;
  @IsOptional() @Type(() => Boolean) @IsBoolean() mine?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize?: number;
}

/**
 * The administrative change queue.
 *
 * Two audiences, deliberately disjoint. The administrator holds the `*_MANAGE`
 * permissions and raises changes; the Risk or Compliance officer holds
 * `admin_change.approve` and decides them, and neither holds the other's. That
 * is why reading the queue is `@RequireAnyPermission` — requiring all of them
 * would lock out both halves of the control.
 */
@ApiTags('Administration — change control')
@Controller({ path: 'admin/changes', version: '1' })
export class AdminChangeController {
  constructor(private readonly changes: AdminChangeService) {}

  @Get()
  @RequireAnyPermission(
    PERMISSIONS.ADMIN_CHANGE_APPROVE,
    PERMISSIONS.USER_MANAGE,
    PERMISSIONS.ROLE_MANAGE,
    PERMISSIONS.BRANCH_MANAGE,
    PERMISSIONS.APPROVAL_MATRIX_MANAGE,
    PERMISSIONS.NOTIFICATION_TEMPLATE_MANAGE,
  )
  @ApiOperation({ summary: 'Change requests, oldest undecided first.' })
  async list(
    @Query() query: ChangeQueryDto,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.changes.list(query, actorFrom(staff, request));
  }

  @Get(':id')
  @RequireAnyPermission(
    PERMISSIONS.ADMIN_CHANGE_APPROVE,
    PERMISSIONS.USER_MANAGE,
    PERMISSIONS.ROLE_MANAGE,
    PERMISSIONS.BRANCH_MANAGE,
    PERMISSIONS.APPROVAL_MATRIX_MANAGE,
    PERMISSIONS.NOTIFICATION_TEMPLATE_MANAGE,
  )
  @ApiOperation({
    summary: 'One change request, with its diff against the record as it stands.',
    description:
      'The diff is recomputed on read rather than stored, so an approver sees whether the ' +
      'request has gone stale now — not whether it had when somebody last looked.',
  })
  async get(@Param('id') id: string) {
    return this.changes.get(id);
  }

  @Post()
  @RequireAnyPermission(
    PERMISSIONS.USER_MANAGE,
    PERMISSIONS.ROLE_MANAGE,
    PERMISSIONS.BRANCH_MANAGE,
    PERMISSIONS.APPROVAL_MATRIX_MANAGE,
    PERMISSIONS.NOTIFICATION_TEMPLATE_MANAGE,
  )
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Raise a change against platform configuration.',
    description:
      'Creates a draft. Nothing is written to the target record until somebody other than ' +
      'the author approves it.',
  })
  async raise(
    @Body() body: RaiseChangeDto,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
    @CorrelationId() correlationId?: string,
  ) {
    assertMayAdminister(staff, body.entity);

    return this.changes.raise(
      {
        entity: body.entity,
        operation: body.operation,
        targetId: body.targetId ?? null,
        proposed: body.proposed,
        changeReason: body.changeReason,
      },
      actorFrom(staff, request, correlationId),
    );
  }

  @Patch(':id')
  @RequireAnyPermission(
    PERMISSIONS.USER_MANAGE,
    PERMISSIONS.ROLE_MANAGE,
    PERMISSIONS.BRANCH_MANAGE,
    PERMISSIONS.APPROVAL_MATRIX_MANAGE,
    PERMISSIONS.NOTIFICATION_TEMPLATE_MANAGE,
  )
  @ApiOperation({ summary: 'Edit a draft. Anything already submitted is refused.' })
  async update(
    @Param('id') id: string,
    @Body() body: UpdateChangeDto,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
    @CorrelationId() correlationId?: string,
  ) {
    return this.changes.update(
      id,
      body.proposed,
      body.changeReason,
      actorFrom(staff, request, correlationId),
    );
  }

  @Post(':id/submit')
  @RequireAnyPermission(
    PERMISSIONS.USER_MANAGE,
    PERMISSIONS.ROLE_MANAGE,
    PERMISSIONS.BRANCH_MANAGE,
    PERMISSIONS.APPROVAL_MATRIX_MANAGE,
    PERMISSIONS.NOTIFICATION_TEMPLATE_MANAGE,
  )
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Submit a draft for approval.',
    description:
      'Freezes it. Without this step a draft could be edited between the approver reading it ' +
      'and deciding.',
  })
  async submit(
    @Param('id') id: string,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
    @CorrelationId() correlationId?: string,
  ) {
    return this.changes.submit(id, actorFrom(staff, request, correlationId));
  }

  @Post(':id/withdraw')
  @RequireAnyPermission(
    PERMISSIONS.USER_MANAGE,
    PERMISSIONS.ROLE_MANAGE,
    PERMISSIONS.BRANCH_MANAGE,
    PERMISSIONS.APPROVAL_MATRIX_MANAGE,
    PERMISSIONS.NOTIFICATION_TEMPLATE_MANAGE,
  )
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retract your own request before it is decided.' })
  async withdraw(
    @Param('id') id: string,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
    @CorrelationId() correlationId?: string,
  ) {
    return this.changes.withdraw(id, actorFrom(staff, request, correlationId));
  }

  @Post(':id/approve')
  @RequirePermissions(PERMISSIONS.ADMIN_CHANGE_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Approve a change and apply it.',
    description:
      'Requires `admin_change.approve`, which the administrator who raises changes ' +
      'deliberately does not hold, and refuses the author by name — maker-checker is about ' +
      'the act, not only the capability. Approval and effect happen in one transaction, ' +
      'together with the audit entry.',
  })
  async approve(
    @Param('id') id: string,
    @Body() body: DecideChangeDto,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
    @CorrelationId() correlationId?: string,
  ) {
    return this.changes.approve(id, body.note, actorFrom(staff, request, correlationId));
  }

  @Post(':id/reject')
  @RequirePermissions(PERMISSIONS.ADMIN_CHANGE_APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decline a change. Nothing is written to the target record.' })
  async reject(
    @Param('id') id: string,
    @Body() body: RejectChangeDto,
    @CurrentUser() staff: AuthSubject,
    @Req() request: AuthenticatedRequest,
    @CorrelationId() correlationId?: string,
  ) {
    return this.changes.reject(id, body.note, actorFrom(staff, request, correlationId));
  }
}

/**
 * Narrows the route guard to the entity actually being changed.
 *
 * The guard admits anyone holding *any* manage permission, because one endpoint
 * serves all five entities. Without this check, somebody holding only
 * `branch.manage` could raise a change against a role — the coarse guard would
 * pass and the request would sit in the queue looking legitimate.
 */
function assertMayAdminister(staff: AuthSubject, entity: AdminChangeEntity): void {
  const required = MANAGE_PERMISSION[entity];

  if (!staff.permissions.includes(required)) {
    throw new ForbiddenException({
      code: ApiErrorCode.INSUFFICIENT_PERMISSION,
      message: 'This action is not permitted.',
    });
  }
}

/** Everything the audit trail needs about WHO and WHERE, from the request. */
function actorFrom(
  staff: AuthSubject,
  request: AuthenticatedRequest & { headers?: Record<string, string | string[] | undefined> },
  correlationId?: string,
) {
  const userAgent = request.headers?.['user-agent'];

  return {
    staffId: staff.staffId,
    roles: staff.roleCodes,
    ipAddress: request.ip ?? null,
    userAgent: Array.isArray(userAgent) ? userAgent.join(' ') : userAgent ?? null,
    sessionId: request.sessionId ?? null,
    correlationId: correlationId ?? request.correlationId ?? null,
  };
}
