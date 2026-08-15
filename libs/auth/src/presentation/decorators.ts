import {
  SetMetadata,
  createParamDecorator,
  type CustomDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { Permission } from '@los/permissions';
import type { AuthSubject } from '@los/permissions';

export const PUBLIC_ROUTE_KEY = 'los:public-route';
export const REQUIRED_PERMISSIONS_KEY = 'los:required-permissions';
export const MFA_REQUIRED_KEY = 'los:mfa-required';

/**
 * Marks a route as reachable without authentication.
 *
 * The guard is registered globally and denies by default, so a new controller is
 * protected the moment it is written. Exposure is opt-in and visible in review
 * as an explicit `@Public()` — the reverse arrangement, where protection is
 * opt-in, means one forgotten decorator silently publishes customer data.
 */
export const Public = (): CustomDecorator<string> => SetMetadata(PUBLIC_ROUTE_KEY, true);

/**
 * Declares the permissions a route requires. All listed are required.
 *
 * Typed as `Permission`, so a typo is a compile error rather than a guard that
 * silently denies — or, far worse, a guard checking a permission nobody holds
 * and therefore failing closed only in the case that mattered.
 */
export const RequirePermissions = (...permissions: Permission[]): CustomDecorator<string> =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

/**
 * Requires that the session has completed multi-factor authentication.
 *
 * Applied to the routes that move money, expose decrypted identifiers, or change
 * access — a session resumed from a stolen cookie should not be able to release
 * a disbursement on the strength of a password entered hours ago.
 */
export const RequireMfa = (): CustomDecorator<string> => SetMetadata(MFA_REQUIRED_KEY, true);

export interface AuthenticatedRequest {
  authSubject?: AuthSubject;
  sessionId?: string;
  correlationId?: string;
  ip?: string;
}

/** Injects the authenticated subject resolved by the guard. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthSubject | undefined => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.authSubject;
  },
);

/** Injects the correlation id, for audit records written inside a handler. */
export const CorrelationId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string | undefined => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.correlationId;
  },
);
