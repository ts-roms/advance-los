import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import { ApiErrorCode, type ApiErrorResponse, type ApiFieldError } from '@los/shared';

/**
 * Translates every thrown error into the single API error contract.
 *
 * Two rules govern this file:
 *
 * **Nothing internal crosses the boundary.** Stack traces, SQL, Prisma error
 * text and provider payloads are logged against the trace id and never sent to
 * the client. A stack trace tells an attacker the framework, the file layout and
 * often the query; it tells a legitimate caller nothing they can act on.
 *
 * **Every response carries a traceId.** When a customer telephones about a
 * failed submission, that string is what turns "it didn't work" into a specific
 * request in the logs.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request & { correlationId?: string }>();

    const traceId = request.correlationId ?? 'unknown';
    const body = this.toErrorResponse(exception, traceId, request.url);

    // 5xx means we are at fault and someone needs to look; 4xx is the caller's
    // problem and is logged at a level that does not page anyone.
    if (body.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.url} -> ${body.statusCode} ${body.code} [trace ${traceId}]`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else {
      this.logger.warn(
        `${request.method} ${request.url} -> ${body.statusCode} ${body.code} [trace ${traceId}]`,
      );
    }

    response.status(body.statusCode).json(body);
  }

  private toErrorResponse(exception: unknown, traceId: string, path: string): ApiErrorResponse {
    const timestamp = new Date().toISOString();

    // --- Zod: request body failed validation ---------------------------------
    if (exception instanceof ZodError) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'The request could not be processed because some fields are invalid.',
        errors: exception.issues.map(
          (issue): ApiFieldError => ({
            field: issue.path.join('.'),
            code: issue.code.toUpperCase(),
            message: issue.message,
          }),
        ),
        traceId,
        timestamp,
        path,
      };
    }

    // --- Domain-level validation ---------------------------------------------
    // A QuoteError means the caller asked for something the product does not
    // offer — an amount out of range, a term that is not on the list. That is
    // the caller's problem and it has a specific, actionable message, so it must
    // not fall through to a generic 500 telling them something went wrong on our
    // side.
    const domainError = this.asDomainError(exception);
    if (domainError) {
      return {
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: domainError.code,
        message: domainError.message,
        traceId,
        timestamp,
        path,
      };
    }

    // --- Nest HttpException, including our own coded throws ------------------
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();

      if (typeof payload === 'object' && payload !== null) {
        const structured = payload as Record<string, unknown>;
        const { message, errors } = this.normaliseMessage(structured, exception.message);

        return {
          statusCode: status,
          code: (structured['code'] as string) ?? this.defaultCodeFor(status),
          message,
          errors,
          traceId,
          timestamp,
          path,
        };
      }

      return {
        statusCode: status,
        code: this.defaultCodeFor(status),
        message: typeof payload === 'string' ? payload : exception.message,
        traceId,
        timestamp,
        path,
      };
    }

    // --- Prisma ---------------------------------------------------------------
    // Matched structurally rather than with `instanceof`, so this filter does
    // not have to import the generated client and drag it into the bundle.
    const prismaCode = this.prismaErrorCode(exception);
    if (prismaCode) {
      return this.fromPrismaError(prismaCode, traceId, timestamp, path);
    }

    // --- Anything else --------------------------------------------------------
    // The message is deliberately generic. An unexpected error's own message is
    // as likely to contain a connection string as anything useful.
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ApiErrorCode.INTERNAL_ERROR,
      message: 'Something went wrong on our side. Please try again.',
      traceId,
      timestamp,
      path,
    };
  }

  /**
   * Normalises Nest's ValidationPipe output into the documented contract.
   *
   * class-validator hands back `message` as a *string array* — one entry per
   * failed constraint, with the field name embedded in prose. The contract
   * promises a single human-readable `message` plus a structured `errors[]` that
   * a form can map onto its inputs. Passing the array straight through, as the
   * default filter does, means every client has to special-case validation
   * responses.
   *
   * The field name is recovered from the leading token of each message, which is
   * how class-validator formats them ("amount must be a string").
   */
  private normaliseMessage(
    payload: Record<string, unknown>,
    fallback: string,
  ): { message: string; errors?: ApiFieldError[] } {
    const raw = payload['message'];

    if (Array.isArray(payload['errors'])) {
      return {
        message: typeof raw === 'string' ? raw : fallback,
        errors: payload['errors'] as ApiFieldError[],
      };
    }

    if (Array.isArray(raw)) {
      const errors = raw
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry): ApiFieldError => {
          const field = entry.split(' ')[0] ?? '';
          return {
            field,
            code: /should not exist/.test(entry) ? 'UNEXPECTED_PROPERTY' : 'INVALID',
            message: entry,
          };
        });

      return {
        message: 'The request could not be processed because some fields are invalid.',
        errors,
      };
    }

    return { message: typeof raw === 'string' ? raw : fallback };
  }

  /**
   * Domain errors that describe something the caller can fix.
   *
   * Matched structurally by `name`, so the filter need not import the libraries
   * that raise them — and so a new bounded context can join the list without
   * this file depending on it.
   *
   * `AffordabilityError` was missing here, and the effect was worth writing
   * down: assessing a file whose income had not been verified returned "Something
   * went wrong on our side. Please try again." The caller's actual problem —
   * verify an income source first — was in the server log and nowhere the
   * analyst could see, and retrying, as instructed, could never work.
   */
  private asDomainError(exception: unknown): { code: string; message: string } | null {
    if (typeof exception !== 'object' || exception === null) return null;

    const candidate = exception as { name?: unknown; code?: unknown; message?: unknown };
    const named = ['QuoteError', 'AffordabilityError'];

    if (typeof candidate.name !== 'string' || !named.includes(candidate.name)) return null;

    return {
      code: typeof candidate.code === 'string' ? candidate.code : 'VALIDATION_ERROR',
      message: typeof candidate.message === 'string' ? candidate.message : 'Invalid request.',
    };
  }

  private prismaErrorCode(exception: unknown): string | null {
    if (typeof exception !== 'object' || exception === null) return null;
    const candidate = exception as { name?: unknown; code?: unknown };
    const isPrisma =
      typeof candidate.name === 'string' && candidate.name.startsWith('PrismaClient');
    return isPrisma && typeof candidate.code === 'string' ? candidate.code : null;
  }

  private fromPrismaError(
    prismaCode: string,
    traceId: string,
    timestamp: string,
    path: string,
  ): ApiErrorResponse {
    switch (prismaCode) {
      case 'P2002': // unique constraint
        return {
          statusCode: HttpStatus.CONFLICT,
          code: ApiErrorCode.CONFLICT,
          // The violated column is not named: on a customer table it would
          // confirm whether a given email or mobile number is registered.
          message: 'A record with these details already exists.',
          traceId,
          timestamp,
          path,
        };
      case 'P2025': // record not found
        return {
          statusCode: HttpStatus.NOT_FOUND,
          code: ApiErrorCode.NOT_FOUND,
          message: 'The requested record was not found.',
          traceId,
          timestamp,
          path,
        };
      case 'P2003': // foreign key
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          code: ApiErrorCode.VALIDATION_ERROR,
          message: 'The request refers to a record that does not exist.',
          traceId,
          timestamp,
          path,
        };
      case 'P2034': // write conflict / deadlock — retryable
        return {
          statusCode: HttpStatus.CONFLICT,
          code: ApiErrorCode.CONFLICT,
          message: 'The record was modified concurrently. Please retry.',
          traceId,
          timestamp,
          path,
        };
      default:
        return {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          code: ApiErrorCode.INTERNAL_ERROR,
          message: 'Something went wrong on our side. Please try again.',
          traceId,
          timestamp,
          path,
        };
    }
  }

  private defaultCodeFor(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return ApiErrorCode.VALIDATION_ERROR;
      case HttpStatus.UNAUTHORIZED:
        return ApiErrorCode.UNAUTHENTICATED;
      case HttpStatus.FORBIDDEN:
        return ApiErrorCode.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ApiErrorCode.NOT_FOUND;
      case HttpStatus.CONFLICT:
        return ApiErrorCode.CONFLICT;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ApiErrorCode.RATE_LIMIT_EXCEEDED;
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ApiErrorCode.SERVICE_UNAVAILABLE;
      default:
        return ApiErrorCode.INTERNAL_ERROR;
    }
  }
}
