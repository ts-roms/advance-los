'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ApiClient, ApiError, type RequestError } from './client';
import type {
  ApplicationResponse,
  ContractResponse,
  CustomerResponse,
  DisbursementResponse,
  LoanAccountResponse,
  LoanSummaryResponse,
  PageResponse,
  PaymentResponse,
  PendingApprovalResponse,
  AdminProductResponse,
  ProductVersionResponse,
  PortalSessionResponse,
  CollectionCaseRow,
  CollectionCaseDetail,
  PortalApplicationResponse,
  PortalLoanResponse,
  QueueFilters,
  RecordedCreditResponse,
  QueueRowResponse,
  ProductSummaryResponse,
  ProductTermsResponse,
  QuoteResponse,
  SessionResponse,
  SignInResponse,
  StaffRowResponse,
  StaffDetailResponse,
  RoleRowResponse,
  PermissionCatalogueResponse,
  BranchRowResponse,
  AuthorityRowResponse,
  TemplateRowResponse,
  AdminLookupsResponse,
  AdminChangeRowResponse,
  AdminChangeDetailResponse,
  AuditRowResponse,
  AuditFilters,
} from './resources';
import type {
  AdminChangeEntity,
  AdminChangeOperation,
} from '@los/shared';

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
  queue: (query: string) => ['queue', query] as const,
  loans: (query: string) => ['loans', query] as const,
  loan: (id: string) => ['loans', 'detail', id] as const,
  loanPayments: (id: string) => ['loans', 'detail', id, 'payments'] as const,
  recordedCredit: (id: string) => ['applications', id, 'credit'] as const,
  pendingApproval: (id: string) => ['applications', id, 'approval'] as const,
  adminProducts: ['admin', 'products'] as const,
  collections: (query: string) => ['collections', query] as const,
  collectionCase: (id: string) => ['collections', 'case', id] as const,
  portalSession: ['portal', 'session'] as const,
  portalApplications: ['portal', 'applications'] as const,
  portalApplication: (id: string) => ['portal', 'applications', id] as const,
  portalLoans: ['portal', 'loans'] as const,
  portalLoan: (id: string) => ['portal', 'loans', id] as const,
  productVersion: (id: string) => ['admin', 'products', 'versions', id] as const,
  adminStaff: (query: string) => ['admin', 'staff', query] as const,
  adminStaffMember: (id: string) => ['admin', 'staff', 'detail', id] as const,
  adminRoles: ['admin', 'roles'] as const,
  adminPermissions: ['admin', 'permissions'] as const,
  adminBranches: ['admin', 'branches'] as const,
  adminAuthority: ['admin', 'authority'] as const,
  adminTemplates: ['admin', 'templates'] as const,
  adminLookups: ['admin', 'lookups'] as const,
  adminChanges: (query: string) => ['admin', 'changes', query] as const,
  adminChange: (id: string) => ['admin', 'changes', 'detail', id] as const,
  adminAudit: (query: string) => ['admin', 'audit', query] as const,
  adminAuditActions: ['admin', 'audit', 'actions'] as const,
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

/** Drops empty filters so the key and the URL both stay stable. */
function toQueryString(filters: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === '') continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function useApplicationQueue(
  filters: QueueFilters,
): UseQueryResult<PageResponse<QueueRowResponse>, RequestError> {
  const client = useApiClient();
  const query = toQueryString({ ...filters });

  return useQuery({
    queryKey: queryKeys.queue(query),
    queryFn: () => client.get<PageResponse<QueueRowResponse>>(`/api/v1/applications${query}`),
    // A work queue is shared: another officer picking up a file should show up
    // without a manual refresh, but not so eagerly that the table flickers
    // while someone is reading it.
    staleTime: 15_000,
    // Keeps the previous page on screen while the next loads, so paging and
    // filtering do not blank the table.
    placeholderData: (previous) => previous,
  });
}

export function useLoanList(
  filters: { status?: string; q?: string; page?: number; pageSize?: number },
): UseQueryResult<PageResponse<LoanSummaryResponse>, RequestError> {
  const client = useApiClient();
  const query = toQueryString({ ...filters });

  return useQuery({
    queryKey: queryKeys.loans(query),
    queryFn: () => client.get<PageResponse<LoanSummaryResponse>>(`/api/v1/loans${query}`),
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  });
}

export function useLoanAccount(id: string | null): UseQueryResult<LoanAccountResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.loan(id ?? ''),
    queryFn: () => client.get<LoanAccountResponse>(`/api/v1/loans/${id}`),
    enabled: Boolean(id),
  });
}

export function useLoanPayments(id: string | null): UseQueryResult<PaymentResponse[], RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.loanPayments(id ?? ''),
    queryFn: () => client.get<PaymentResponse[]>(`/api/v1/loans/${id}/payments`),
    enabled: Boolean(id),
  });
}

export function useRecordedCredit(
  applicationId: string | null,
  options: { enabled?: boolean } = {},
): UseQueryResult<RecordedCreditResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.recordedCredit(applicationId ?? ''),
    queryFn: () =>
      client.get<RecordedCreditResponse>(`/api/v1/applications/${applicationId}/assessment`),
    enabled: Boolean(applicationId) && options.enabled !== false,
    // A 403 means this role cannot see credit detail; retrying cannot change it.
    retry: (failureCount, error) => !(error instanceof ApiError) && failureCount < 2,
  });
}

export function usePendingApproval(
  applicationId: string | null,
  options: { enabled?: boolean } = {},
): UseQueryResult<{ pending: PendingApprovalResponse | null }, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.pendingApproval(applicationId ?? ''),
    queryFn: () =>
      client.get<{ pending: PendingApprovalResponse | null }>(
        `/api/v1/applications/${applicationId}/approvals`,
      ),
    enabled: Boolean(applicationId) && options.enabled !== false,
    retry: (failureCount, error) => !(error instanceof ApiError) && failureCount < 2,
  });
}

export function useAssess(applicationId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<unknown, RequestError, void>({
    mutationFn: () => client.post(`/api/v1/applications/${applicationId}/assess`),
    // Assessment writes an immutable record and moves the application. Retrying
    // it automatically would produce a second assessment for one click.
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.application(applicationId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.recordedCredit(applicationId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.pendingApproval(applicationId) });
      void queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });
}

export function useApprovalAction(applicationId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<
    unknown,
    RequestError,
    { decision: 'APPROVE' | 'REJECT'; comment?: string }
  >({
    mutationFn: (input) =>
      client.post(`/api/v1/applications/${applicationId}/approvals/act`, input),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.application(applicationId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.recordedCredit(applicationId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.pendingApproval(applicationId) });
      void queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });
}

export function useAcceptOffer(applicationId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<ContractResponse, RequestError, void>({
    mutationFn: () => client.post<ContractResponse>(`/api/v1/applications/${applicationId}/accept-offer`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.application(applicationId) });
      void queryClient.invalidateQueries({ queryKey: ['queue'] });
    },
  });
}

export function useSignContract(applicationId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<{ id: string; loanNumber: string }, RequestError, { signatoryName: string }>({
    mutationFn: (input) =>
      client.post<{ id: string; loanNumber: string }>(
        `/api/v1/applications/${applicationId}/sign-contract`,
        input,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.application(applicationId) });
      void queryClient.invalidateQueries({ queryKey: ['queue'] });
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
    },
  });
}

export interface DisburseInput {
  method: string;
  beneficiaryName: string;
  beneficiaryAccountNumber: string;
  beneficiaryBank?: string;
  /**
   * Supplied by the caller, not generated here.
   *
   * A key minted inside the mutation would be new on every React retry, which
   * is precisely when idempotency has to hold. The screen mints one per
   * *attempt the user makes* and reuses it across retries of that attempt.
   */
  idempotencyKey: string;
}

export function useDisburse(loanId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<DisbursementResponse, RequestError, DisburseInput>({
    mutationFn: ({ idempotencyKey, ...body }) =>
      client.post<DisbursementResponse>(`/api/v1/loans/${loanId}/disburse`, body, {
        idempotencyKey,
      }),
    // Not retried automatically. A failed payout is a human decision, not
    // something a client should repeat on its own.
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.loan(loanId) });
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
    },
  });
}

export interface PostPaymentInput {
  amount: string;
  method: string;
  receivedAt?: string;
  externalReference?: string;
  idempotencyKey: string;
}

export function usePostPayment(loanId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<PaymentResponse, RequestError, PostPaymentInput>({
    mutationFn: ({ idempotencyKey, ...body }) =>
      client.post<PaymentResponse>(`/api/v1/loans/${loanId}/payments`, body, { idempotencyKey }),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.loan(loanId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.loanPayments(loanId) });
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
    },
  });
}

export function useAdminProducts(): UseQueryResult<
  { items: AdminProductResponse[] },
  RequestError
> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminProducts,
    queryFn: () => client.get<{ items: AdminProductResponse[] }>('/api/v1/admin/products'),
  });
}

export function useProductVersion(
  id: string | null,
): UseQueryResult<ProductVersionResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.productVersion(id ?? ''),
    queryFn: () => client.get<ProductVersionResponse>(`/api/v1/admin/products/versions/${id}`),
    enabled: Boolean(id),
  });
}

/** Invalidates the catalogue and the version, which every product mutation moves. */
function useProductMutationOptions(versionId?: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.adminProducts });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'products', 'versions'] });
    // The public catalogue changes the moment a version takes effect.
    void queryClient.invalidateQueries({ queryKey: queryKeys.products });
    if (versionId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.productVersion(versionId) });
    }
  };
}

export function useDraftVersion(productCode: string) {
  const client = useApiClient();
  const onSuccess = useProductMutationOptions();

  return useMutation<ProductVersionResponse, RequestError, void>({
    mutationFn: () =>
      client.post<ProductVersionResponse>(`/api/v1/admin/products/${productCode}/versions`),
    retry: false,
    onSuccess,
  });
}

export interface UpdateVersionInput {
  baseAnnualRate?: string;
  minAmount?: string;
  maxAmount?: string;
  minTermMonths?: number;
  maxTermMonths?: number;
  minAge?: number;
  maxAgeAtMaturity?: number;
  minMonthlyGrossIncome?: string;
  maxDebtToIncomeRatio?: string;
  latePenaltyRate?: string;
  latePenaltyGraceDays?: number;
  gracePeriodDays?: number;
}

export function useUpdateVersion(versionId: string) {
  const client = useApiClient();
  const onSuccess = useProductMutationOptions(versionId);

  return useMutation<ProductVersionResponse, RequestError, UpdateVersionInput>({
    mutationFn: (input) =>
      client.patch<ProductVersionResponse>(`/api/v1/admin/products/versions/${versionId}`, input),
    retry: false,
    onSuccess,
  });
}

export function useSubmitVersion(versionId: string) {
  const client = useApiClient();
  const onSuccess = useProductMutationOptions(versionId);

  return useMutation<ProductVersionResponse, RequestError, void>({
    mutationFn: () =>
      client.post<ProductVersionResponse>(`/api/v1/admin/products/versions/${versionId}/submit`),
    retry: false,
    onSuccess,
  });
}

export function usePublishVersion(versionId: string) {
  const client = useApiClient();
  const onSuccess = useProductMutationOptions(versionId);

  return useMutation<ProductVersionResponse, RequestError, { changeReason: string }>({
    mutationFn: (input) =>
      client.post<ProductVersionResponse>(
        `/api/v1/admin/products/versions/${versionId}/publish`,
        input,
      ),
    retry: false,
    onSuccess,
  });
}

export function useReversePayment(loanId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<PaymentResponse, RequestError, { paymentId: string; reason: string }>({
    mutationFn: ({ paymentId, reason }) =>
      client.post<PaymentResponse>(`/api/v1/payments/${paymentId}/reverse`, { reason }),
    // Never retried automatically. Reversing takes money back off a borrower's
    // account, and the API treats a repeat as a retry rather than refusing it,
    // so a silent retry would hide a failure worth seeing.
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.loan(loanId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.loanPayments(loanId) });
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
    },
  });
}

export function useCollectionsQueue(filters: { assignment?: string; status?: string }) {
  const client = useApiClient();
  const query = toQueryString({ ...filters });

  return useQuery<{ items: CollectionCaseRow[] }, RequestError>({
    queryKey: queryKeys.collections(query),
    queryFn: () => client.get<{ items: CollectionCaseRow[] }>(`/api/v1/collections${query}`),
    // A shared work queue: another officer picking up a case should appear
    // without a manual refresh.
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  });
}

export function useCollectionCase(id: string | null) {
  const client = useApiClient();
  return useQuery<CollectionCaseDetail, RequestError>({
    queryKey: queryKeys.collectionCase(id ?? ''),
    queryFn: () => client.get<CollectionCaseDetail>(`/api/v1/collections/${id}`),
    enabled: Boolean(id),
  });
}

/** Every collections mutation moves both the case and the queue it sits in. */
function useCaseMutationSuccess(caseId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.collectionCase(caseId) });
    void queryClient.invalidateQueries({ queryKey: ['collections'] });
    void queryClient.invalidateQueries({ queryKey: ['loans'] });
  };
}

export interface LogActivityInput {
  type: string;
  outcome?: string;
  note?: string;
  promisedAmount?: string;
  promisedDate?: string;
  contactedPerson?: string;
}

export function useLogCollectionActivity(caseId: string) {
  const client = useApiClient();
  const onSuccess = useCaseMutationSuccess(caseId);

  return useMutation<CollectionCaseDetail, RequestError, LogActivityInput>({
    mutationFn: (input) =>
      client.post<CollectionCaseDetail>(`/api/v1/collections/${caseId}/activities`, input),
    retry: false,
    onSuccess,
  });
}

export function useAssignCase(caseId: string) {
  const client = useApiClient();
  const onSuccess = useCaseMutationSuccess(caseId);

  return useMutation<CollectionCaseDetail, RequestError, { staffId?: string }>({
    mutationFn: (input) =>
      client.post<CollectionCaseDetail>(`/api/v1/collections/${caseId}/assign`, input),
    retry: false,
    onSuccess,
  });
}

export function useWaivePenalty(caseId: string) {
  const client = useApiClient();
  const onSuccess = useCaseMutationSuccess(caseId);

  return useMutation<CollectionCaseDetail, RequestError, { amount: string; reason: string }>({
    mutationFn: (input) =>
      client.post<CollectionCaseDetail>(`/api/v1/collections/${caseId}/waive-penalty`, input),
    retry: false,
    onSuccess,
  });
}

// --- Borrower portal -------------------------------------------------------
//
// Deliberately a separate set of hooks and query keys from the staff ones. They
// hit different endpoints behind a different guard, and sharing a cache key
// between the two would be one bug away from showing a borrower a staff view.

export function usePortalSession(): UseQueryResult<PortalSessionResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.portalSession,
    queryFn: () => client.get<PortalSessionResponse>('/api/v1/portal/me'),
    retry: false,
    staleTime: 60_000,
  });
}

export function usePortalSignIn() {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<
    { customer: NonNullable<PortalSessionResponse['customer']> },
    RequestError,
    { email: string; password: string }
  >({
    mutationFn: (credentials) => client.post('/api/v1/portal/sign-in', credentials),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.portalSession });
    },
  });
}

export function usePortalSignOut() {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<void, RequestError, void>({
    mutationFn: () => client.post<void>('/api/v1/portal/sign-out'),
    // Cleared, not invalidated: everything cached belongs to the borrower who
    // just left.
    onSuccess: () => queryClient.clear(),
  });
}

export function usePortalApplications(): UseQueryResult<
  { items: PortalApplicationResponse[] },
  RequestError
> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.portalApplications,
    queryFn: () => client.get<{ items: PortalApplicationResponse[] }>('/api/v1/portal/applications'),
  });
}

export function usePortalApplication(
  id: string | null,
): UseQueryResult<PortalApplicationResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.portalApplication(id ?? ''),
    queryFn: () => client.get<PortalApplicationResponse>(`/api/v1/portal/applications/${id}`),
    enabled: Boolean(id),
  });
}

export function usePortalLoans(): UseQueryResult<{ items: PortalLoanResponse[] }, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.portalLoans,
    queryFn: () => client.get<{ items: PortalLoanResponse[] }>('/api/v1/portal/loans'),
  });
}

export function usePortalLoan(id: string | null): UseQueryResult<PortalLoanResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.portalLoan(id ?? ''),
    queryFn: () => client.get<PortalLoanResponse>(`/api/v1/portal/loans/${id}`),
    enabled: Boolean(id),
  });
}

export function usePortalAcceptOffer(applicationId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();

  return useMutation<ContractResponse, RequestError, void>({
    mutationFn: () =>
      client.post<ContractResponse>(`/api/v1/portal/applications/${applicationId}/accept-offer`),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.portalApplications });
      void queryClient.invalidateQueries({ queryKey: queryKeys.portalApplication(applicationId) });
    },
  });
}

// --- Administration ---------------------------------------------------------
//
// Every configuration write returns an `AdminChangeDetailResponse` rather than
// the changed record, because nothing has changed yet: a request is raised,
// frozen, and applied only once somebody other than its author approves it. So
// these mutations invalidate the change queue, and only the *approval*
// invalidates the directory it eventually touches.

export function useAdminStaff(
  filters: { q?: string; status?: string; branchId?: string; roleCode?: string; page?: number } = {},
): UseQueryResult<PageResponse<StaffRowResponse>, RequestError> {
  const client = useApiClient();
  const query = toQueryString({ ...filters });

  return useQuery({
    queryKey: queryKeys.adminStaff(query),
    queryFn: () => client.get<PageResponse<StaffRowResponse>>(`/api/v1/admin/staff${query}`),
    placeholderData: (previous) => previous,
  });
}

export function useAdminStaffMember(
  id: string | null,
): UseQueryResult<StaffDetailResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminStaffMember(id ?? ''),
    queryFn: () => client.get<StaffDetailResponse>(`/api/v1/admin/staff/${id}`),
    enabled: Boolean(id),
  });
}

export function useAdminRoles(): UseQueryResult<{ items: RoleRowResponse[] }, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminRoles,
    queryFn: () => client.get<{ items: RoleRowResponse[] }>('/api/v1/admin/roles'),
  });
}

export function usePermissionCatalogue(): UseQueryResult<
  PermissionCatalogueResponse,
  RequestError
> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminPermissions,
    queryFn: () => client.get<PermissionCatalogueResponse>('/api/v1/admin/permissions'),
    // The catalogue is compiled in. It cannot change without a deployment, and
    // a deployment reloads the page anyway.
    staleTime: 30 * 60_000,
  });
}

export function useAdminBranches(): UseQueryResult<{ items: BranchRowResponse[] }, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminBranches,
    queryFn: () => client.get<{ items: BranchRowResponse[] }>('/api/v1/admin/branches'),
  });
}

export function useAdminAuthority(): UseQueryResult<
  { items: AuthorityRowResponse[] },
  RequestError
> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminAuthority,
    queryFn: () => client.get<{ items: AuthorityRowResponse[] }>('/api/v1/admin/authority'),
  });
}

export function useAdminTemplates(): UseQueryResult<
  { items: TemplateRowResponse[] },
  RequestError
> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminTemplates,
    queryFn: () => client.get<{ items: TemplateRowResponse[] }>('/api/v1/admin/templates'),
  });
}

export function useAdminLookups(): UseQueryResult<AdminLookupsResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminLookups,
    queryFn: () => client.get<AdminLookupsResponse>('/api/v1/admin/lookups'),
    staleTime: 5 * 60_000,
  });
}

export function useAdminChanges(
  filters: { status?: string; entity?: string; mine?: boolean; page?: number } = {},
): UseQueryResult<PageResponse<AdminChangeRowResponse>, RequestError> {
  const client = useApiClient();
  const query = toQueryString({ ...filters, mine: filters.mine ? 'true' : undefined });

  return useQuery({
    queryKey: queryKeys.adminChanges(query),
    queryFn: () => client.get<PageResponse<AdminChangeRowResponse>>(`/api/v1/admin/changes${query}`),
    // A shared approval queue: another officer deciding a request should show up
    // without a manual refresh.
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  });
}

export function useAdminChange(
  id: string | null,
): UseQueryResult<AdminChangeDetailResponse, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminChange(id ?? ''),
    queryFn: () => client.get<AdminChangeDetailResponse>(`/api/v1/admin/changes/${id}`),
    enabled: Boolean(id),
    // Never served stale. The drift check is recomputed on every read, and a
    // cached "no drift" is precisely the answer that must not be trusted when
    // somebody is about to approve on the strength of it.
    staleTime: 0,
  });
}

/**
 * Invalidation after a change moves.
 *
 * `applied` distinguishes the two cases. Raising or submitting a request
 * touches only the queue; approving it writes through to a configuration table,
 * and at that point the directory, the session's own permissions, and the audit
 * log are all potentially different.
 */
function useChangeMutationSuccess(options: { applied?: boolean } = {}) {
  const queryClient = useQueryClient();

  return () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'changes'] });

    if (options.applied) {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'staff'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminRoles });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminBranches });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAuthority });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminTemplates });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminLookups });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAudit('') });
      // An approved role change can alter the approver's own permissions, and
      // the navigation is drawn from them.
      void queryClient.invalidateQueries({ queryKey: queryKeys.session });
    }
  };
}

export interface RaiseChangeInput {
  entity: AdminChangeEntity;
  operation: AdminChangeOperation;
  targetId?: string;
  proposed: Record<string, unknown>;
  changeReason: string;
}

export function useRaiseChange() {
  const client = useApiClient();
  const onSuccess = useChangeMutationSuccess();

  return useMutation<AdminChangeDetailResponse, RequestError, RaiseChangeInput>({
    mutationFn: (input) => client.post<AdminChangeDetailResponse>('/api/v1/admin/changes', input),
    retry: false,
    onSuccess,
  });
}

/**
 * Raises a change and submits it for approval as one action.
 *
 * Two requests, because the API models drafting and submitting separately — a
 * draft is editable and a submitted request is frozen, and that distinction
 * earns its keep when somebody prepares a change over several sittings. But the
 * common case is one person filling one form with one intent, and making them
 * press a second button to make it visible to an approver only produces requests
 * that sit in a queue nobody is waiting on.
 *
 * Not retried. A retry would raise a *second* request rather than resubmitting
 * the first, which the one-open-per-record constraint then rejects — leaving a
 * confusing conflict in place of the original failure.
 */
export function useRaiseChangeForApproval() {
  const client = useApiClient();
  const onSuccess = useChangeMutationSuccess();

  return useMutation<AdminChangeDetailResponse, RequestError, RaiseChangeInput>({
    mutationFn: async (input) => {
      const created = await client.post<AdminChangeDetailResponse>('/api/v1/admin/changes', input);
      return client.post<AdminChangeDetailResponse>(`/api/v1/admin/changes/${created.id}/submit`);
    },
    retry: false,
    onSuccess,
  });
}

export function useUpdateChange(id: string) {
  const client = useApiClient();
  const onSuccess = useChangeMutationSuccess();

  return useMutation<
    AdminChangeDetailResponse,
    RequestError,
    { proposed: Record<string, unknown>; changeReason?: string }
  >({
    mutationFn: (input) =>
      client.patch<AdminChangeDetailResponse>(`/api/v1/admin/changes/${id}`, input),
    retry: false,
    onSuccess,
  });
}

export function useSubmitChange(id: string) {
  const client = useApiClient();
  const onSuccess = useChangeMutationSuccess();

  return useMutation<AdminChangeDetailResponse, RequestError, void>({
    mutationFn: () =>
      client.post<AdminChangeDetailResponse>(`/api/v1/admin/changes/${id}/submit`),
    retry: false,
    onSuccess,
  });
}

export function useWithdrawChange(id: string) {
  const client = useApiClient();
  const onSuccess = useChangeMutationSuccess();

  return useMutation<AdminChangeDetailResponse, RequestError, void>({
    mutationFn: () =>
      client.post<AdminChangeDetailResponse>(`/api/v1/admin/changes/${id}/withdraw`),
    retry: false,
    onSuccess,
  });
}

export function useApproveChange(id: string) {
  const client = useApiClient();
  const onSuccess = useChangeMutationSuccess({ applied: true });

  return useMutation<AdminChangeDetailResponse, RequestError, { note?: string }>({
    mutationFn: (input) =>
      client.post<AdminChangeDetailResponse>(`/api/v1/admin/changes/${id}/approve`, input),
    // Never retried automatically. Approving writes configuration and a repeat
    // is refused rather than absorbed, so a silent retry would hide a failure
    // worth seeing.
    retry: false,
    onSuccess,
  });
}

export function useRejectChange(id: string) {
  const client = useApiClient();
  const onSuccess = useChangeMutationSuccess();

  return useMutation<AdminChangeDetailResponse, RequestError, { note: string }>({
    mutationFn: (input) =>
      client.post<AdminChangeDetailResponse>(`/api/v1/admin/changes/${id}/reject`, input),
    retry: false,
    onSuccess,
  });
}

export function useAuditLog(
  filters: AuditFilters = {},
): UseQueryResult<PageResponse<AuditRowResponse>, RequestError> {
  const client = useApiClient();
  const query = toQueryString({ ...filters });

  return useQuery({
    queryKey: queryKeys.adminAudit(query),
    queryFn: () => client.get<PageResponse<AuditRowResponse>>(`/api/v1/admin/audit${query}`),
    placeholderData: (previous) => previous,
  });
}

export function useAuditActions(): UseQueryResult<{ items: string[] }, RequestError> {
  const client = useApiClient();
  return useQuery({
    queryKey: queryKeys.adminAuditActions,
    queryFn: () => client.get<{ items: string[] }>('/api/v1/admin/audit/actions'),
    staleTime: 5 * 60_000,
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
