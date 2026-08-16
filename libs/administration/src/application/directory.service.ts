import { Injectable, NotFoundException } from '@nestjs/common';
import { ApiErrorCode } from '@los/shared';
import {
  ALL_PERMISSIONS,
  HIGH_RISK_PERMISSIONS,
  parsePermission,
  ROLE_DEFINITIONS,
  type Permission,
} from '@los/permissions';
// Reads across identity, product and platform tables. Same documented debt as
// the other read-heavy services: a repository port per table would be five
// interfaces whose only implementation is the one below.
// eslint-disable-next-line no-restricted-imports
import { PrismaService } from '@los/database';
import { segregationWarnings } from '../domain/administered-entities';

export interface StaffFilters {
  q?: string;
  status?: string;
  branchId?: string;
  roleCode?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Everything the administration screens read.
 *
 * Read-only by construction: nothing here writes, because every write goes
 * through `AdminChangeService` and its second pair of eyes. Splitting the two
 * apart is what makes that guarantee checkable — a reviewer can see at a glance
 * that this file cannot change anything.
 */
@Injectable()
export class DirectoryService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------------------
  // Staff
  // ---------------------------------------------------------------------------

  async listStaff(filters: StaffFilters) {
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
    const term = filters.q?.trim();

    const where = {
      deletedAt: null,
      status: filters.status ? (filters.status as never) : undefined,
      branchId: filters.branchId,
      ...(filters.roleCode ? { roles: { some: { role: { code: filters.roleCode } } } } : {}),
      ...(term && term.length >= 2
        ? {
            OR: [
              { firstName: { contains: term, mode: 'insensitive' as const } },
              { lastName: { contains: term, mode: 'insensitive' as const } },
              { email: { contains: term, mode: 'insensitive' as const } },
              { employeeNo: { contains: term, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.staffUser.findMany({
        where,
        include: { branch: true, roles: { include: { role: true } } },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.staffUser.count({ where }),
    ]);

    return {
      items: rows.map((staff) => this.toStaffRow(staff)),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getStaff(id: string) {
    const staff = await this.prisma.staffUser.findUnique({
      where: { id },
      include: { branch: true, roles: { include: { role: true } } },
    });

    if (!staff || staff.deletedAt) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Staff member not found.',
      });
    }

    return {
      ...this.toStaffRow(staff),
      // Read from the roles they hold rather than from a session, so an
      // administrator can see what somebody *would* be able to do before
      // deciding whether that is right.
      effectivePermissions: await this.effectivePermissions(staff.id),
      mfaEnrolled: staff.mfaEnrolledAt !== null,
      lastLoginAt: staff.lastLoginAt?.toISOString() ?? null,
      lockedUntil: staff.lockedUntil?.toISOString() ?? null,
      // Never the hash itself. Whether a local password is set is administrative
      // information; the hash is not, and would end up in an audit payload.
      hasLocalPassword: staff.passwordHash !== null,
      createdAt: staff.createdAt.toISOString(),
    };
  }

  private toStaffRow(staff: {
    id: string;
    employeeNo: string;
    email: string;
    firstName: string;
    lastName: string;
    status: string;
    branchId: string | null;
    branch: { code: string; name: string } | null;
    roles: { role: { code: string; name: string } }[];
  }) {
    return {
      id: staff.id,
      employeeNo: staff.employeeNo,
      email: staff.email,
      firstName: staff.firstName,
      lastName: staff.lastName,
      fullName: `${staff.firstName} ${staff.lastName}`,
      status: staff.status,
      branchId: staff.branchId,
      branchName: staff.branch?.name ?? null,
      branchCode: staff.branch?.code ?? null,
      roleCodes: staff.roles.map((assignment) => assignment.role.code).sort(),
      roleNames: staff.roles.map((assignment) => assignment.role.name).sort(),
    };
  }

  private async effectivePermissions(staffId: string): Promise<string[]> {
    const assignments = await this.prisma.staffRoleAssignment.findMany({
      where: { staffId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });

    const granted = new Set<string>();
    for (const assignment of assignments) {
      for (const grant of assignment.role.permissions) {
        granted.add(grant.permission.code);
      }
    }

    return [...granted].sort();
  }

  // ---------------------------------------------------------------------------
  // Roles
  // ---------------------------------------------------------------------------

  async listRoles() {
    const roles = await this.prisma.role.findMany({
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { assignments: true } },
      },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    });

    return {
      items: roles.map((role) => {
        const permissions = role.permissions.map((grant) => grant.permission.code).sort();
        const seeded = ROLE_DEFINITIONS.find((definition) => definition.code === role.code);

        return {
          id: role.id,
          code: role.code,
          name: role.name,
          description: role.description,
          isSystem: role.isSystem,
          permissions,
          assignedCount: role._count.assignments,
          /**
           * Whether the role's grants still match the seeded defaults.
           *
           * Worth surfacing rather than inferring: a system role whose
           * permissions have been edited is a deliberate local decision, and
           * whoever inherits this platform should be able to see which roles
           * were changed without diffing against the catalogue by hand.
           */
          divergedFromDefault:
            seeded !== undefined &&
            JSON.stringify([...seeded.permissions].sort()) !== JSON.stringify(permissions),
          warnings: segregationWarnings(permissions),
        };
      }),
    };
  }

  /**
   * The permission catalogue, grouped by resource for the grid.
   *
   * Sourced from the compiled catalogue rather than the `permission` table. The
   * catalogue is the source of truth — the table is seeded from it — and reading
   * the table would hide the case that matters most: a permission that exists in
   * code, guards a route, and was never seeded. Showing it as present-but-absent
   * is how somebody finds that out.
   */
  async permissionCatalogue() {
    const seeded = await this.prisma.permission.findMany({ select: { code: true } });
    const inDatabase = new Set(seeded.map((row) => row.code));

    const groups = new Map<string, { code: string; action: string; highRisk: boolean; seeded: boolean }[]>();

    for (const permission of ALL_PERMISSIONS) {
      const { resource, action } = parsePermission(permission);
      const bucket = groups.get(resource) ?? [];
      bucket.push({
        code: permission,
        action,
        highRisk: (HIGH_RISK_PERMISSIONS as readonly Permission[]).includes(permission),
        seeded: inDatabase.has(permission),
      });
      groups.set(resource, bucket);
    }

    return {
      groups: [...groups.entries()]
        .map(([resource, permissions]) => ({
          resource,
          permissions: permissions.sort((a, b) => a.action.localeCompare(b.action)),
        }))
        .sort((a, b) => a.resource.localeCompare(b.resource)),
    };
  }

  // ---------------------------------------------------------------------------
  // Branches
  // ---------------------------------------------------------------------------

  async listBranches() {
    const branches = await this.prisma.branch.findMany({
      where: { deletedAt: null },
      include: { _count: { select: { staff: true, loanApplications: true } } },
      orderBy: [{ code: 'asc' }],
    });

    const namesById = new Map(branches.map((branch) => [branch.id, branch.name]));

    return {
      items: branches.map((branch) => ({
        id: branch.id,
        code: branch.code,
        name: branch.name,
        isActive: branch.isActive,
        parentBranchId: branch.parentBranchId,
        parentBranchName: branch.parentBranchId
          ? namesById.get(branch.parentBranchId) ?? null
          : null,
        addressLine1: branch.addressLine1,
        addressLine2: branch.addressLine2,
        city: branch.city,
        province: branch.province,
        postalCode: branch.postalCode,
        countryCode: branch.countryCode,
        // Both counts are what make deactivation a decision rather than a click:
        // a branch with staff attached and applications booked against it is not
        // one somebody should switch off without knowing.
        staffCount: branch._count.staff,
        applicationCount: branch._count.loanApplications,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Approval authority
  // ---------------------------------------------------------------------------

  async listApprovalMatrix() {
    const [tiers, branches, products] = await Promise.all([
      this.prisma.approvalMatrix.findMany({
        orderBy: [{ stepNumber: 'asc' }, { minAmount: 'asc' }],
      }),
      this.prisma.branch.findMany({ select: { id: true, code: true, name: true } }),
      this.prisma.loanProduct.findMany({ select: { id: true, code: true, name: true } }),
    ]);

    const branchesById = new Map(branches.map((branch) => [branch.id, branch]));
    const productsById = new Map(products.map((product) => [product.id, product]));

    return {
      items: tiers.map((tier) => ({
        id: tier.id,
        code: tier.code,
        name: tier.name,
        productId: tier.productId,
        productName: tier.productId ? productsById.get(tier.productId)?.name ?? null : null,
        branchId: tier.branchId,
        branchName: tier.branchId ? branchesById.get(tier.branchId)?.name ?? null : null,
        riskGrade: tier.riskGrade,
        // Money crosses this boundary as a string. A JSON number would be parsed
        // as a double before any code here could stop it (ADR-0003).
        minAmount: String(tier.minAmount),
        maxAmount: tier.maxAmount === null ? null : String(tier.maxAmount),
        currency: tier.currency,
        requiredRoleCode: tier.requiredRoleCode,
        stepNumber: tier.stepNumber,
        requiredApprovals: tier.requiredApprovals,
        allowsSelfApproval: tier.allowsSelfApproval,
        escalationHours: tier.escalationHours,
        escalationRoleCode: tier.escalationRoleCode,
        isActive: tier.isActive,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Notification templates
  // ---------------------------------------------------------------------------

  /**
   * Templates, newest version of each first.
   *
   * Superseded versions are returned alongside rather than hidden: a
   * `Notification` records the version it was rendered from, so the old text is
   * the answer to "what exactly did we send this customer?" and deleting it from
   * the view would make that unanswerable from the portal.
   */
  async listTemplates() {
    const templates = await this.prisma.notificationTemplate.findMany({
      orderBy: [{ code: 'asc' }, { channel: 'asc' }, { locale: 'asc' }, { version: 'desc' }],
    });

    const grouped = new Map<string, typeof templates>();

    for (const template of templates) {
      const key = `${template.code}|${template.channel}|${template.locale}`;
      grouped.set(key, [...(grouped.get(key) ?? []), template]);
    }

    return {
      items: [...grouped.values()].flatMap((versions) => {
        const [current, ...superseded] = versions;
        // A group only exists because a row was pushed into it, so this cannot
        // happen — but `flatMap` narrows the type without an assertion, which is
        // cheaper than being wrong about it later.
        if (!current) return [];

        return [{
          id: current.id,
          code: current.code,
          channel: current.channel,
          locale: current.locale,
          subject: current.subject,
          body: current.body,
          variables: [...current.variables].sort(),
          isActive: current.isActive,
          version: current.version,
          updatedAt: current.updatedAt.toISOString(),
          history: superseded.map((template) => ({
            id: template.id,
            version: template.version,
            subject: template.subject,
            body: template.body,
            updatedAt: template.updatedAt.toISOString(),
          })),
        }];
      }),
    };
  }

  // ---------------------------------------------------------------------------
  // Lookups for the pickers
  // ---------------------------------------------------------------------------

  async lookups() {
    const [branches, roles, products] = await Promise.all([
      this.prisma.branch.findMany({
        where: { deletedAt: null, isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.role.findMany({
        select: { id: true, code: true, name: true, isSystem: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.loanProduct.findMany({
        select: { id: true, code: true, name: true },
        orderBy: { sortOrder: 'asc' },
      }),
    ]);

    return { branches, roles, products };
  }
}
