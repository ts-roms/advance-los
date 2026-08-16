import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CUSTOMER_ROUTE_KEY } from './customer-session.guard';
import { hasAllPermissions, hasAnyPermission, type Permission } from '@los/permissions';
import { ApiErrorCode } from '@los/shared';
import {
  ANY_PERMISSION_KEY,
  MFA_REQUIRED_KEY,
  PUBLIC_ROUTE_KEY,
  REQUIRED_PERMISSIONS_KEY,
  type AuthenticatedRequest,
} from './decorators';

/**
 * Enforces route-level authorisation.
 *
 * Registered globally in the API module, so the default for every route is
 * "authenticated and explicitly permitted". A handler with no decorators is
 * reachable only by an authenticated caller, and a handler that needs a
 * capability must say so.
 *
 * Three deliberate details:
 *
 * - **Denies when no permissions are declared on a non-public route.** A route
 *   that forgot its `@RequirePermissions` is a bug, and failing closed surfaces
 *   it in development instead of leaving an unguarded endpoint in production.
 * - **Distinguishes 401 from 403.** Not signed in is recoverable by signing in;
 *   signed in without authority is not, and telling the two apart is what lets
 *   the client do the right thing.
 * - **Never reports which permission was missing to the caller.** The response
 *   says the action is not permitted; the specific capability goes to the audit
 *   log. Enumerating the permission model to an unauthorised caller helps only
 *   an attacker mapping the system.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const handlerAndClass = [context.getHandler(), context.getClass()];

    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_KEY, handlerAndClass);
    if (isPublic) {
      return true;
    }

    // Borrower-portal routes are authorised by `CustomerSessionGuard`, which
    // has already rejected anything without a valid customer session. They
    // carry no permissions by design — a borrower's authority is "my own
    // records", enforced by deriving the id from the session, not by a grant.
    //
    // This is an exemption from deny-by-default, so it is narrow: it needs the
    // explicit `@CustomerRoute()` marker, exactly as `@Public()` does.
    const isCustomerRoute = this.reflector.getAllAndOverride<boolean>(
      CUSTOMER_ROUTE_KEY,
      handlerAndClass,
    );
    if (isCustomerRoute) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const subject = request.authSubject;

    if (!subject) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHENTICATED,
        message: 'Sign in to continue.',
      });
    }

    const requiresMfa = this.reflector.getAllAndOverride<boolean>(MFA_REQUIRED_KEY, handlerAndClass);
    if (requiresMfa && !request.sessionId) {
      throw new ForbiddenException({
        code: ApiErrorCode.MFA_REQUIRED,
        message: 'This action requires multi-factor authentication.',
      });
    }

    const required = this.reflector.getAllAndOverride<Permission[]>(
      REQUIRED_PERMISSIONS_KEY,
      handlerAndClass,
    );

    // The looser rule, for a route that serves two audiences holding
    // deliberately disjoint permissions. Read separately so that "all of"
    // remains what an undecorated `@RequirePermissions` means.
    const anyOf = this.reflector.getAllAndOverride<Permission[]>(
      ANY_PERMISSION_KEY,
      handlerAndClass,
    );

    const declared = (required?.length ?? 0) > 0 || (anyOf?.length ?? 0) > 0;

    if (!declared) {
      // A non-public route that declares no permissions is a mistake. Failing
      // closed turns it into a test failure rather than an open endpoint.
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'This action is not permitted.',
      });
    }

    // Both are enforced when both are present: `@RequirePermissions` keeps
    // meaning "all of these", and `@RequireAnyPermission` adds "and at least one
    // of those" rather than replacing it.
    if (required && required.length > 0 && !hasAllPermissions(subject, required)) {
      throw new ForbiddenException({
        code: ApiErrorCode.INSUFFICIENT_PERMISSION,
        message: 'This action is not permitted.',
      });
    }

    if (anyOf && anyOf.length > 0 && !hasAnyPermission(subject, anyOf)) {
      throw new ForbiddenException({
        code: ApiErrorCode.INSUFFICIENT_PERMISSION,
        message: 'This action is not permitted.',
      });
    }

    return true;
  }
}
