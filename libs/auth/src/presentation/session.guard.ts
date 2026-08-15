import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { StaffAuthenticationService } from '../application/staff-authentication.service';
import type { AuthenticatedRequest } from './decorators';

export const SESSION_COOKIE_NAME = 'los_session';

/**
 * Resolves the caller's session and attaches the authenticated subject.
 *
 * Runs before `PermissionsGuard`, which then decides whether that subject may do
 * what is being asked. Separating the two keeps "who are you?" apart from "may
 * you?", so a route can be authenticated but unauthorised and the caller gets a
 * 403 rather than a confusing 401.
 *
 * This guard never rejects. A missing, expired or revoked token simply leaves
 * `authSubject` unset, and `PermissionsGuard` produces the 401 — so there is
 * exactly one place deciding what an unauthenticated caller is told, and it
 * cannot accidentally disagree with itself.
 *
 * It also does not check `@Public()`: a public route with a valid session still
 * gets its subject attached, which lets a handler personalise a response without
 * becoming an authenticated route.
 *
 * The token comes from an HttpOnly cookie first and the Authorization header
 * second. The cookie is the browser path and is unreachable from JavaScript, so
 * an XSS bug cannot exfiltrate a staff session; the header serves service
 * callers and the API documentation.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: StaffAuthenticationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & AuthenticatedRequest>();
    const token = this.extractToken(request);

    if (token) {
      const resolved = await this.auth.resolveSession(token);
      if (resolved) {
        request.authSubject = resolved.subject;
        request.sessionId = resolved.sessionId;
      }
    }

    return true;
  }

  private extractToken(request: Request): string | null {
    const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
    const fromCookie = cookies?.[SESSION_COOKIE_NAME];
    if (fromCookie) return fromCookie;

    const header = request.header('authorization');
    if (header?.toLowerCase().startsWith('bearer ')) {
      return header.slice(7).trim() || null;
    }

    return null;
  }
}
