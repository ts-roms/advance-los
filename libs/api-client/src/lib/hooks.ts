'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ApiClient, ApiError, type RequestError } from './client';
import type {
  ApplicationResponse,
  CustomerResponse,
  ProductSummaryResponse,
  ProductTermsResponse,
  QuoteResponse,
  SessionResponse,
  SignInResponse,
} from './resources';

const ApiClientContext = React.createContext<ApiClient | null>(null);

export interface ApiClientProviderProps {
  baseUrl: string;
  children: React.ReactNode;
}

export function ApiClientProvider({ baseUrl, children }: ApiClientProviderProps) {
  // Memoised on baseUrl: a new client on every render would defeat any future
  // per-client state and churn the query cache's identity.
  const client = React.useMemo(() => new ApiClient({ baseUrl }), [baseUrl]);
  return React.createElement(ApiClientContext.Provider, { value: client }, children);
}

export function useApiClient(): ApiClient {
  const client = React.useContext(ApiClientContext);
  if (!client) {
    throw new Error('useApiClient must be used inside an ApiClientProvider.');
  }
  return client;
}

/**
 * Query keys, centralised.
 *
 * Scattering key arrays across components makes targeted invalidation
 * guesswork — you end up either invalidating everything or missing the one
 * query that mattered.
 */
export const queryKeys = {
  session: ['session'] as const,
  products: ['products'] as const,
  product: (code: string) => ['products', code] as const,
  quote: (code: string, amount: string, term: number) => ['quote', code, amount, term] as const,
  application: (id: string) => ['applications', id] as const,
  customerSearch: (term: string) => ['customers', 'search', term] as const,
};

export function useSession(): UseQueryResult<SessionResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.session,
    queryFn: () => client.get<SessionResponse>('/api/v1/auth/me'),
    // The session endpoint is public and returns `{ authenticated: false }`
    // rather than 401, so a retry would never change the answer.
    retry: false,
    staleTime: 60_000,
  });
}

export function useSignIn() {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<SignInResponse, RequestError, { email: string; password: string }>({
    mutationFn: (credentials) =>
      client.post<SignInResponse>('/api/v1/auth/staff/sign-in', credentials),
    onSuccess: () => {
      // The permission set drives what the UI offers, so it must be refetched
      // before the next screen renders rather than read from a stale cache.
      void queryClient.invalidateQueries({ queryKey: queryKeys.session });
    },
  });
}

export function useSignOut() {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<void, RequestError, void>({
    mutationFn: () => client.post<void>('/api/v1/auth/staff/sign-out'),
    onSuccess: () => {
      // Everything cached was fetched under the old session. Clearing rather
      // than invalidating avoids briefly re-rendering another user's data.
      queryClient.clear();
    },
  });
}

export function useProducts(): UseQueryResult<{ items: ProductSummaryResponse[] }, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.products,
    queryFn: () => client.get<{ items: ProductSummaryResponse[] }>('/api/v1/products'),
    // The catalogue changes when a product version is published, not minute to
    // minute.
    staleTime: 5 * 60_000,
  });
}

export function useProductTerms(code: string | null): UseQueryResult<ProductTermsResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.product(code ?? ''),
    queryFn: () => client.get<ProductTermsResponse>(`/api/v1/products/${code}`),
    enabled: Boolean(code),
    staleTime: 5 * 60_000,
  });
}

export function useQuote(
  code: string | null,
  amount: string,
  termMonths: number,
  options: { enabled?: boolean } = {},
): UseQueryResult<QuoteResponse, RequestError> {
  const client = useApiClient();

  return useQuery({
    queryKey: queryKeys.quote(code ?? '', amount, termMonths),
    queryFn: () =>
      client.post<QuoteResponse>(`/api/v1/products/${code}/quote`, { amount, termMonths }),
    enabled: Boolean(code) && amount !== '' && termMonths > 0 && options.enabled !== false,
    // An amount outside the product's range returns 422. That is the user
    // typing, not a transient failure, so retrying only wastes a rate-limit
    // allowance that the quote endpoint guards tightly.
    retry: (failureCount, error) => !(error instanceof ApiError) && failureCount < 2,
    staleTime: 60_000,
  });
}

export function useApplication(id: string | null): UseQueryResult<ApplicationResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.application(id ?? ''),
    queryFn: () => client.get<ApplicationResponse>(`/api/v1/applications/${id}`),
    enabled: Boolean(id),
  });
}

export function useCreateApplication() {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<
    ApplicationResponse,
    RequestError,
    {
      productCode: string;
      customerId: string;
      requestedAmount: string;
      requestedTermMonths: number;
      purpose?: string;
    }
  >({
    mutationFn: (input) => client.post<ApplicationResponse>('/api/v1/applications', input),
    onSuccess: (application) => {
      // Seed the cache so navigating to the application does not refetch what
      // the response already contains.
      queryClient.setQueryData(queryKeys.application(application.id), application);
    },
  });
}

export function useSaveApplicationDraft(applicationId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<
    ApplicationResponse,
    RequestError,
    {
      requestedAmount?: string;
      requestedTermMonths?: number;
      purpose?: string;
      completedSteps?: string[];
      currentStep?: string;
    }
  >({
    mutationFn: (input) =>
      client.patch<ApplicationResponse>(`/api/v1/applications/${applicationId}`, input),
    onSuccess: (application) => {
      queryClient.setQueryData(queryKeys.application(applicationId), application);
    },
  });
}

export function useSubmitApplication(applicationId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<{ applicationNumber: string; status: string }, RequestError, void>({
    mutationFn: () =>
      client.post<{ applicationNumber: string; status: string }>(
        `/api/v1/applications/${applicationId}/submit`,
      ),
    onSuccess: () => {
      // Submission changes status, editability and readiness together, so the
      // whole application is refetched rather than patched field by field.
      void queryClient.invalidateQueries({ queryKey: queryKeys.application(applicationId) });
    },
  });
}

export function useCustomerSearch(term: string): UseQueryResult<{ items: CustomerResponse[] }, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.customerSearch(term),
    queryFn: () =>
      client.get<{ items: CustomerResponse[] }>(
        `/api/v1/customers?q=${encodeURIComponent(term)}`,
      ),
    // Mirrors the API's own two-character floor, so a single keystroke does not
    // fire a request that is guaranteed to return nothing.
    enabled: term.trim().length >= 2,
  });
}
