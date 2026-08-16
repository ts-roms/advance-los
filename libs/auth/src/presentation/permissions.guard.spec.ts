import { describe, expect, it } from 'vitest';
import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { PERMISSIONS, ROLES, getRoleDefinition, type AuthSubject } from '@los/permissions';
import { PermissionsGuard } from './permissions.guard';
import {
  ANY_PERMISSION_KEY,
  MFA_REQUIRED_KEY,
  PUBLIC_ROUTE_KEY,
  REQUIRED_PERMISSIONS_KEY,
  type AuthenticatedRequest,
} from './decorators';

/** Minimal Reflector stand-in returning fixed metadata. */
function reflectorReturning(metadata: Record<string, unknown>) {
  return {
    getAllAndOverride: (key: string) => metadata[key],
  } as never;
}

function contextWith(request: AuthenticatedRequest): ExecutionContext {
  return {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

const analyst: AuthSubject = {
  staffId: 'staff-1',
  roleCodes: [ROLES.CREDIT_ANALYST],
  permissions: getRoleDefinition(ROLES.CREDIT_ANALYST)?.permissions ?? [],
  branchId: 'branch-1',
};

describe('PermissionsGuard', () => {
  it('allows a public route without authentication', () => {
    const guard = new PermissionsGuard(reflectorReturning({ [PUBLIC_ROUTE_KEY]: true }));
    expect(guard.canActivate(contextWith({}))).toBe(true);
  });

  it('rejects an unauthenticated caller with 401', () => {
    const guard = new PermissionsGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS_KEY]: [PERMISSIONS.APPLICATION_READ] }),
    );
    expect(() => guard.canActivate(contextWith({}))).toThrow(UnauthorizedException);
  });

  it('allows a caller holding the required permission', () => {
    const guard = new PermissionsGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS_KEY]: [PERMISSIONS.CREDIT_ASSESS] }),
    );
    expect(guard.canActivate(contextWith({ authSubject: analyst }))).toBe(true);
  });

  it('rejects a caller lacking the required permission with 403', () => {
    // An analyst assesses and approves small tickets, but never releases funds.
    const guard = new PermissionsGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS_KEY]: [PERMISSIONS.DISBURSEMENT_RELEASE] }),
    );
    expect(() => guard.canActivate(contextWith({ authSubject: analyst }))).toThrow(
      ForbiddenException,
    );
  });

  it('requires every listed permission, not merely one', () => {
    const guard = new PermissionsGuard(
      reflectorReturning({
        [REQUIRED_PERMISSIONS_KEY]: [PERMISSIONS.CREDIT_ASSESS, PERMISSIONS.DISBURSEMENT_RELEASE],
      }),
    );
    expect(() => guard.canActivate(contextWith({ authSubject: analyst }))).toThrow(
      ForbiddenException,
    );
  });

  it('denies a non-public route that declares no permissions', () => {
    // Failing closed on a missing @RequirePermissions turns a forgotten
    // decorator into a test failure rather than an open endpoint.
    const guard = new PermissionsGuard(reflectorReturning({}));
    expect(() => guard.canActivate(contextWith({ authSubject: analyst }))).toThrow(
      ForbiddenException,
    );
  });

  it('does not disclose which permission was missing', () => {
    // Enumerating the permission model to an unauthorised caller only helps
    // someone mapping the system.
    const guard = new PermissionsGuard(
      reflectorReturning({ [REQUIRED_PERMISSIONS_KEY]: [PERMISSIONS.DISBURSEMENT_RELEASE] }),
    );
    try {
      guard.canActivate(contextWith({ authSubject: analyst }));
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(JSON.stringify((error as ForbiddenException).getResponse())).not.toContain(
        PERMISSIONS.DISBURSEMENT_RELEASE,
      );
    }
  });

  it('admits a caller holding any one of the listed alternatives', () => {
    // The administrative change queue serves two audiences whose permission sets
    // are deliberately disjoint, so "all of" would lock out both.
    const guard = new PermissionsGuard(
      reflectorReturning({
        [ANY_PERMISSION_KEY]: [PERMISSIONS.CREDIT_ASSESS, PERMISSIONS.ADMIN_CHANGE_APPROVE],
      }),
    );
    expect(guard.canActivate(contextWith({ authSubject: analyst }))).toBe(true);
  });

  it('rejects a caller holding none of the listed alternatives', () => {
    const guard = new PermissionsGuard(
      reflectorReturning({
        [ANY_PERMISSION_KEY]: [PERMISSIONS.ADMIN_CHANGE_APPROVE, PERMISSIONS.ROLE_MANAGE],
      }),
    );
    expect(() => guard.canActivate(contextWith({ authSubject: analyst }))).toThrow(
      ForbiddenException,
    );
  });

  it('enforces both rules when a route carries each', () => {
    // `@RequireAnyPermission` narrows further; it never widens what
    // `@RequirePermissions` already demanded.
    const guard = new PermissionsGuard(
      reflectorReturning({
        [REQUIRED_PERMISSIONS_KEY]: [PERMISSIONS.CREDIT_ASSESS],
        [ANY_PERMISSION_KEY]: [PERMISSIONS.ROLE_MANAGE, PERMISSIONS.ADMIN_CHANGE_APPROVE],
      }),
    );
    expect(() => guard.canActivate(contextWith({ authSubject: analyst }))).toThrow(
      ForbiddenException,
    );
  });

  it('rejects an MFA-required route when the session has not satisfied MFA', () => {
    const guard = new PermissionsGuard(
      reflectorReturning({
        [MFA_REQUIRED_KEY]: true,
        [REQUIRED_PERMISSIONS_KEY]: [PERMISSIONS.CREDIT_ASSESS],
      }),
    );
    expect(() => guard.canActivate(contextWith({ authSubject: analyst }))).toThrow(
      ForbiddenException,
    );
  });
});
