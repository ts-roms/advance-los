'use client';

import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiClientProvider, ApiError } from '@los/api-client';
import { Toaster } from '@los/ui';

/**
 * Client-side providers.
 *
 * The API base URL comes from `NEXT_PUBLIC_API_BASE_URL` because this runs in
 * the browser: the portal is a pure API client (ADR-0007), so it never reads a
 * server-only secret and there is nothing here worth hiding.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Refetching every time a credit officer alt-tabs back is noise, and
            // on a queue view it is a burst of requests for data that has not
            // changed.
            refetchOnWindowFocus: false,
            staleTime: 30_000,
            retry: (failureCount, error) => {
              // 4xx means the request was wrong — the wrong permission, a bad
              // amount, an expired session. Retrying cannot fix any of those and
              // only burns the rate-limit allowance.
              if (error instanceof ApiError && error.statusCode < 500) return false;
              return failureCount < 2;
            },
          },
          mutations: {
            // Never retried automatically. A mutation here creates an
            // application or submits one; a silent retry risks doing it twice.
            // Retrying is the user's decision, and money-moving endpoints take
            // an idempotency key.
            retry: false,
          },
        },
      }),
  );

  const baseUrl = process.env['NEXT_PUBLIC_API_BASE_URL'] ?? 'http://localhost:3333';

  return (
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider baseUrl={baseUrl}>
        {children}
        {/* Mounted once here rather than per screen, so an action can confirm
            itself after the panel that triggered it has closed. */}
        <Toaster />
      </ApiClientProvider>
    </QueryClientProvider>
  );
}
