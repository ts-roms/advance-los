import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

declare module 'express' {
  interface Request {
    correlationId?: string;
  }
}

/**
 * Attaches a correlation id to every request.
 *
 * The id ties together the HTTP request, the log lines it produced, the audit
 * rows it wrote, the domain events it emitted, and any workflow it started. When
 * an application is stuck and someone asks why, this is what makes the answer
 * findable rather than archaeological.
 *
 * An inbound `x-correlation-id` is honoured so a trace survives across service
 * hops — but it is validated first. The value is echoed back in a response
 * header and written into log lines, so accepting arbitrary client input would
 * allow header injection and log forging.
 */
@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction): void {
    const inbound = request.header(CORRELATION_ID_HEADER);
    const correlationId = isSafeCorrelationId(inbound) ? (inbound as string) : randomUUID();

    request.correlationId = correlationId;
    response.setHeader(CORRELATION_ID_HEADER, correlationId);

    next();
  }
}

/**
 * Accepts only a conservative character set and a bounded length.
 *
 * Anything else is replaced with a fresh id rather than rejected: a malformed
 * trace header is not worth failing a customer's loan application over.
 */
function isSafeCorrelationId(value: string | undefined): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 && /^[A-Za-z0-9._:-]+$/.test(value);
}
