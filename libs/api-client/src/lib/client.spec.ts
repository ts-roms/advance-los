import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, NetworkError, type RequestError } from './client';

const BASE = 'http://api.test';

function mockFetch(response: Partial<Response> & { jsonBody?: unknown }) {
  const stub = vi.fn().mockResolvedValue({
    ok: response.ok ?? true,
    status: response.status ?? 200,
    headers: new Headers(response.headers ?? {}),
    json: () => Promise.resolve(response.jsonBody ?? {}),
  } as Response);
  vi.stubGlobal('fetch', stub);
  return stub;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('request construction', () => {
  it('always sends credentials, so the HttpOnly session cookie travels', () => {
    // Omitting this makes every authenticated call 401 with no visible cause.
    const stub = mockFetch({ jsonBody: { ok: true } });
    void new ApiClient({ baseUrl: BASE }).get('/api/v1/thing');
    expect(stub.mock.calls[0]?.[1]).toMatchObject({ credentials: 'include' });
  });

  it('does not set a content type on a body-less request', () => {
    const stub = mockFetch({ jsonBody: {} });
    void new ApiClient({ baseUrl: BASE }).get('/api/v1/thing');
    const headers = (stub.mock.calls[0]?.[1] as RequestInit).headers as Record<string, string>;
    expect(headers['Content-Type']).toBeUndefined();
  });

  it('passes an idempotency key when given one', () => {
    const stub = mockFetch({ jsonBody: {} });
    void new ApiClient({ baseUrl: BASE }).post('/api/v1/payments', {}, { idempotencyKey: 'abc-123' });
    const headers = (stub.mock.calls[0]?.[1] as RequestInit).headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('abc-123');
  });

  it('strips a trailing slash from the base url', () => {
    const stub = mockFetch({ jsonBody: {} });
    void new ApiClient({ baseUrl: `${BASE}/` }).get('/api/v1/thing');
    expect(stub.mock.calls[0]?.[0]).toBe(`${BASE}/api/v1/thing`);
  });

  it('returns undefined for 204 rather than trying to parse a body', () => {
    mockFetch({ status: 204 });
    return expect(new ApiClient({ baseUrl: BASE }).post('/api/v1/sign-out')).resolves.toBeUndefined();
  });
});

describe('error mapping', () => {
  it('maps a structured API error onto ApiError', async () => {
    mockFetch({
      ok: false,
      status: 422,
      jsonBody: {
        statusCode: 422,
        code: 'TERM_NOT_ALLOWED',
        message: 'Choose one of the available terms.',
        traceId: 'trace-1',
        timestamp: '2026-08-15T00:00:00.000Z',
      },
    });

    await expect(new ApiClient({ baseUrl: BASE }).get('/x')).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 422,
      code: 'TERM_NOT_ALLOWED',
      traceId: 'trace-1',
    });
  });

  it('exposes field errors keyed for a form', async () => {
    mockFetch({
      ok: false,
      status: 400,
      jsonBody: {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Invalid.',
        traceId: 't',
        timestamp: '2026-08-15T00:00:00.000Z',
        errors: [
          { field: 'amount', code: 'INVALID', message: 'first' },
          { field: 'amount', code: 'INVALID', message: 'second' },
          { field: 'termMonths', code: 'REQUIRED', message: 'needed' },
        ],
      },
    });

    try {
      await new ApiClient({ baseUrl: BASE }).post('/x', {});
      expect.unreachable('should have thrown');
    } catch (error) {
      const fields = (error as ApiError).fieldErrors();
      // First message per field wins — three under one input is noise.
      expect(fields).toEqual({ amount: 'first', termMonths: 'needed' });
    }
  });

  it('synthesises an ApiError when a proxy returns a non-JSON error', async () => {
    // A load balancer or WAF answering instead of the API must not produce a
    // second error shape for callers to handle.
    mockFetch({
      ok: false,
      status: 502,
      jsonBody: null,
      headers: { 'x-correlation-id': 'edge-trace' },
    });

    await expect(new ApiClient({ baseUrl: BASE }).get('/x')).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 502,
      code: 'UNEXPECTED_RESPONSE',
      traceId: 'edge-trace',
    });
  });

  it('raises NetworkError when the request cannot be made at all', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(new ApiClient({ baseUrl: BASE }).get('/x')).rejects.toBeInstanceOf(NetworkError);
  });
});

describe('the shared error contract', () => {
  it('lets a caller read field errors without knowing which failure occurred', () => {
    // The defect this prevents: the hooks declared ApiError as the only error
    // type while NetworkError could also be thrown, so calling fieldErrors()
    // crashed the page the first time the API was unreachable.
    const network = new NetworkError(new Error('offline'));
    const api = new ApiError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'bad',
      traceId: 't',
      timestamp: '2026-08-15T00:00:00.000Z',
      errors: [{ field: 'amount', code: 'INVALID', message: 'nope' }],
    });

    for (const error of [network, api] as RequestError[]) {
      expect(typeof error.fieldErrors).toBe('function');
      expect(() => error.fieldErrors()).not.toThrow();
    }

    expect(network.fieldErrors()).toEqual({});
    expect(api.fieldErrors()).toEqual({ amount: 'nope' });
  });

  it('gives a network failure status 0, since there was no response', () => {
    const network = new NetworkError(new Error('offline'));
    expect(network.statusCode).toBe(0);
    expect(network.isUnauthenticated).toBe(false);
    expect(network.isForbidden).toBe(false);
  });

  it('distinguishes unauthenticated from forbidden', () => {
    const build = (statusCode: number) =>
      new ApiError({
        statusCode,
        code: 'X',
        message: 'x',
        traceId: 't',
        timestamp: '2026-08-15T00:00:00.000Z',
      });

    expect(build(401).isUnauthenticated).toBe(true);
    expect(build(401).isForbidden).toBe(false);
    expect(build(403).isForbidden).toBe(true);
    expect(build(403).isUnauthenticated).toBe(false);
  });
});
