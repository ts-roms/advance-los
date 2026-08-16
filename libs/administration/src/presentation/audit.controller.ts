import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsISO8601, IsOptional, IsString, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { RequirePermissions } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import { AuditService } from '@los/audit';

export class AuditQueryDto {
  @IsOptional() @IsString() entityType?: string;
  @IsOptional() @IsString() entityId?: string;
  @IsOptional() @IsString() actorId?: string;
  @IsOptional() @IsString() action?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize?: number;
}

/**
 * Reading the audit trail.
 *
 * There is no write endpoint, and there never will be. Entries are appended by
 * the services that perform the acts, inside the same transaction, and the table
 * rejects UPDATE and DELETE at the database (ADR-0005). An audit trail with an
 * API that can add to it out of band is one whose contents nobody can rely on.
 *
 * The reader lives in the administration context rather than in `libs/audit`
 * because that is where it is used, and because `libs/audit` is a technical
 * capability — giving it an HTTP surface would make every context that records
 * an entry also depend on a controller.
 */
@ApiTags('Administration — audit')
@Controller({ path: 'admin/audit', version: '1' })
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  @ApiOperation({
    summary: 'The audit trail, newest first.',
    description:
      'Every filter narrows an index declared on the table. An unfiltered read is still ' +
      'bounded by the page size — "show me everything" against a table that only grows is a ' +
      'request that gets slower every day it is left in.',
  })
  async search(@Query() query: AuditQueryDto) {
    return this.audit.search({
      entityType: query.entityType,
      entityId: query.entityId,
      actorId: query.actorId,
      action: query.action,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  @Get('actions')
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  @ApiOperation({
    summary: 'The distinct actions present, for the filter.',
    description:
      'Read from the data rather than from a hard-coded list, so a new action recorded by a ' +
      'context added later is filterable without a change here.',
  })
  async actions() {
    return { items: await this.audit.distinctActions() };
  }
}
