import { isApiErrorResponse, type ApiErrorResponse, type ApiFieldError } from '@los/shared';

/**
 * Typed HTTP client for the Advance LOS API.
 *
 * Thin on purpose. It owns three things the calling code should never repeat:
 * sending credentials, turning an error response into a typed exception, and
 * keeping the `traceId` attached to that exception so a support conversation can
 * start from a specific request rather than from "it didn't work".
 */

/**
 * Base for everything the client can throw.
 *
 * Exists so a caller can handle failure without first discriminating the kind.
 * The previous shape declared `ApiError` as the only error type while
 * `NetworkError` could also be thrown, so `error.fieldErrors()` crashed the page
 * the first time the API was unreachable — a type that was simply untrue.
 */
export abstract class RequestError extends Error {
  abstract readonly statusCode: number;
  abstract readonly code: string;

  /** Field errors keyed for React Hook Form's `setError`. Empty when none. */
  fieldErrors(): Record<string, string> {
    return {};
  }

  get isUnauthenticated(): boolean {
    return this.statusCode === 401;
  }

  get isForbidden(): boolean {
    return this.statusCode === 403;
  }
}

export class ApiError extends RequestError {
  readonly statusCode: number;
  readonly code: string;
  readonly errors: ApiFieldError[];
  readonly traceId: string;

  constructor(response: ApiErrorResponse) {
    super(response.message);
    this.name = 'ApiError';
    this.statusCode = response.statusCode;
    this.code = response.code;
    this.errors = response.errors ?? [];
    this.traceId = response.traceId;
  }

  /** Field errors keyed for React Hook Form's `setError`. */
  override fieldErrors(): Record<string, string> {
    const map: Record<string, string> = {};
    for (const error of this.errors) {
      map[error.field] ??= error.message;
    }
    return map;
  }
}

/**
 * Raised when the API cannot be reached at all — a different problem from a 4xx.
 *
 * `statusCode` is 0 because there was no response: the request never reached a
 * server that could give one. Callers can therefore treat every failure
 * uniformly without needing to know which kind they have.
 */
export class NetworkError extends RequestError {
  readonly statusCode = 0;
  readonly code = 'NETWORK_ERROR';

  constructor(cause: unknown) {
    super('Could not reach the server. Check your connection and try again.');
    this.name = 'NetworkError';
    this.cause = cause;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Milliseconds before a request is abandoned. */
  timeoutMs?: number;
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Sent as `Idempotency-Key` on money-moving operations. */
  idempotencyKey?: string;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', path, undefined, options);
  }

  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('POST', path, body, options);
  }

  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('PATCH', path, body, options);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    // A request with no timeout hangs the UI indefinitely when the API is
    // wedged rather than down — the worse of the two failure modes, because
    // nothing tells the user anything.
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), this.timeoutMs);

    const signal = options?.signal
      ? AbortSignal.any([options.signal, timeout.signal])
      : timeout.signal;

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        // The session lives in an HttpOnly cookie, so every request must carry
        // credentials. Without this the browser silently omits it and every
        // authenticated call 401s.
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(options?.idempotencyKey && { 'Idempotency-Key': options.idempotencyKey }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (error) {
      throw new NetworkError(error);
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const payload: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      if (isApiErrorResponse(payload)) {
        throw new ApiError(payload);
      }
      // A non-JSON error means something in front of the API answered — a proxy,
      // a load balancer, a WAF. Synthesised into the same shape so callers have
      // exactly one error type to handle.
      throw new ApiError({
        statusCode: response.status,
        code: 'UNEXPECTED_RESPONSE',
        message: 'The server returned an unexpected response.',
        traceId: response.headers.get('x-correlation-id') ?? 'unknown',
        timestamp: new Date().toISOString(),
      });
    }

    return payload as T;
  }
}
