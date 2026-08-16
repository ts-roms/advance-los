import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiErrorCode } from '@los/shared';
import {
  CustomerAuthenticationService,
  type CustomerSubject,
} from '../application/customer-authentication.service';

export const CUSTOMER_SESSION_COOKIE_NAME = 'los_customer_session';

/** Marks a route as belonging to the borrower portal. */
export const CUSTOMER_ROUTE_KEY = 'los:customer-route';
export const CustomerRoute = () => SetMetadata(CUSTOMER_ROUTE_KEY, true);

export interface CustomerRequest extends Request {
  customer?: CustomerSubject;
  customerSessionId?: string;
  correlationId?: string;
}

/**
 * The borrower's own identity, from their session.
 *
 * There is deliberately no way to ask for *a* customer id. Every portal handler
 * takes the borrower from here, so "show me application X" can only ever mean
 * "show me my application X" — the scoping is a property of how the id is
 * obtained rather than a check each handler has to remember.
 */
export const CurrentCustomer = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CustomerSubject => {
    const request = context.switchToHttp().getRequest<CustomerRequest>();
    if (!request.customer) {
      // Unreachable behind the guard. Thrown rather than returning undefined so
      // a route that somehow escapes the guard fails closed.
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHENTICATED,
        message: 'Sign in to continue.',
      });
    }
    return request.customer;
  },
);

/**
 * Authenticates borrower-portal routes.
 *
 * Unlike `SessionGuard`, this one rejects: a portal route has no meaning
 * without a borrower, and there is no permission guard behind it to produce the
 * 401 instead.
 *
 * A staff cookie is not accepted here and a customer cookie is not accepted by
 * the staff guard — they are different cookie names resolved by different
 * services against different tables. Crossing the two takes a deliberate change
 * in three places rather than one mistake in one.
 */
@Injectable()
export class CustomerSessionGuard implements CanActivate {
  constructor(
    private readonly auth: CustomerAuthenticationService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isCustomerRoute = this.reflector.getAllAndOverride<boolean>(CUSTOMER_ROUTE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!isCustomerRoute) return true;

    const request = context.switchToHttp().getRequest<CustomerRequest>();
    const token = this.extractToken(request);

    if (!token) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHENTICATED,
        message: 'Sign in to continue.',
      });
    }

    const resolved = await this.auth.resolveSession(token);
    if (!resolved) {
      throw new UnauthorizedException({
        code: ApiErrorCode.SESSION_EXPIRED,
        message: 'Your session has ended. Sign in again to continue.',
      });
    }

    request.customer = resolved.subject;
    request.customerSessionId = resolved.sessionId;
    return true;
  }

  private extractToken(request: CustomerRequest): string | null {
    const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
    const fromCookie = cookies?.[CUSTOMER_SESSION_COOKIE_NAME];
    if (fromCookie) return fromCookie;

    const header = request.header?.('authorization');
    if (header?.startsWith('Bearer ')) return header.slice(7);

    return null;
  }
}
