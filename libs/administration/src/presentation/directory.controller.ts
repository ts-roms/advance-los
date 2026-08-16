import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { RequireAnyPermission, RequirePermissions } from '@los/auth';
import { PERMISSIONS } from '@los/permissions';
import { DirectoryService } from '../application/directory.service';

export class StaffQueryDto {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() branchId?: string;
  @IsOptional() @IsString() roleCode?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize?: number;
}

/**
 * The read half of administration.
 *
 * Every route here is a GET, and there is no other kind. Writes live in
 * `AdminChangeController` behind the maker-checker, and keeping the two in
 * separate files is what lets a reviewer confirm that at a glance rather than by
 * reading each handler.
 *
 * Reading is gated more loosely than changing, on purpose. `user.read` is held
 * by the Auditor, who must be able to see who holds what and can change nothing
 * — an access-control model nobody outside the administrator can inspect is not
 * one anybody can assure.
 */
@ApiTags('Administration — directory')
@Controller({ path: 'admin', version: '1' })
export class DirectoryController {
  constructor(private readonly directory: DirectoryService) {}

  // --- Staff ------------------------------------------------------------------

  @Get('staff')
  @RequirePermissions(PERMISSIONS.USER_READ)
  @ApiOperation({ summary: 'The staff directory.' })
  async listStaff(@Query() query: StaffQueryDto) {
    return this.directory.listStaff(query);
  }

  @Get('staff/:id')
  @RequirePermissions(PERMISSIONS.USER_READ)
  @ApiOperation({
    summary: 'One staff member, with the permissions their roles add up to.',
    description:
      'The effective permission set is derived from the roles held, so an administrator can ' +
      'see what somebody would be able to do before deciding whether that is right.',
  })
  async getStaff(@Param('id') id: string) {
    return this.directory.getStaff(id);
  }

  // --- Roles ------------------------------------------------------------------

  @Get('roles')
  @RequireAnyPermission(PERMISSIONS.ROLE_MANAGE, PERMISSIONS.USER_READ)
  @ApiOperation({ summary: 'Roles, their grants, and how many people hold each.' })
  async listRoles() {
    return this.directory.listRoles();
  }

  @Get('permissions')
  @RequireAnyPermission(PERMISSIONS.ROLE_MANAGE, PERMISSIONS.USER_READ)
  @ApiOperation({
    summary: 'The permission catalogue, grouped by resource.',
    description:
      'Read from the compiled catalogue rather than the database table, which is seeded from ' +
      'it. Each entry reports whether it has actually been seeded — a permission that exists ' +
      'in code and guards a route but was never seeded is exactly the thing worth surfacing.',
  })
  async permissionCatalogue() {
    return this.directory.permissionCatalogue();
  }

  // --- Branches ---------------------------------------------------------------

  @Get('branches')
  @RequireAnyPermission(PERMISSIONS.BRANCH_MANAGE, PERMISSIONS.USER_READ)
  @ApiOperation({ summary: 'Branches, with the staff and applications attached to each.' })
  async listBranches() {
    return this.directory.listBranches();
  }

  // --- Approval authority -----------------------------------------------------

  @Get('authority')
  @RequireAnyPermission(PERMISSIONS.APPROVAL_MATRIX_MANAGE, PERMISSIONS.APPROVAL_READ)
  @ApiOperation({ summary: 'The approval authority matrix — who may approve what.' })
  async listAuthority() {
    return this.directory.listApprovalMatrix();
  }

  // --- Notification templates -------------------------------------------------

  @Get('templates')
  @RequirePermissions(PERMISSIONS.NOTIFICATION_TEMPLATE_MANAGE)
  @ApiOperation({
    summary: 'Notification templates, current version first with its history.',
    description:
      'Superseded versions are returned alongside: a notification records the version it was ' +
      'rendered from, so the old text is the answer to what a customer was actually sent.',
  })
  async listTemplates() {
    return this.directory.listTemplates();
  }

  // --- Pickers ----------------------------------------------------------------

  @Get('lookups')
  @RequireAnyPermission(
    PERMISSIONS.USER_READ,
    PERMISSIONS.USER_MANAGE,
    PERMISSIONS.ROLE_MANAGE,
    PERMISSIONS.BRANCH_MANAGE,
    PERMISSIONS.APPROVAL_MATRIX_MANAGE,
    // The approver holds none of the above — that separation is the whole
    // point — but a change request stores ids, and a diff reading
    // `parentBranchId: 01a0…8228 → null` asks somebody to approve a string they
    // cannot evaluate. These are names of branches, roles and products: the
    // reference data needed to read a diff, and nothing more.
    PERMISSIONS.ADMIN_CHANGE_APPROVE,
  )
  @ApiOperation({
    summary: 'Branches, roles and products, for the pickers and for reading a diff.',
  })
  async lookups() {
    return this.directory.lookups();
  }
}
