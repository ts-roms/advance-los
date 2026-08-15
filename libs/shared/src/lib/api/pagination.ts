/**
 * Pagination, filtering and sorting contracts.
 *
 * Two strategies, chosen per endpoint rather than by preference:
 *
 * **Offset** for staff queues and admin tables, where a user expects to jump to
 * page 7 and see a total count.
 *
 * **Cursor** for anything unbounded or high-churn — audit logs, ledger entries,
 * notification feeds. `OFFSET 50000` makes PostgreSQL walk and discard 50,000
 * rows, and on a table receiving concurrent inserts the offsets shift under the
 * reader, so rows are silently skipped or repeated between pages. A keyset
 * cursor has neither problem.
 */

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export interface OffsetPageRequest {
  /** 1-based. */
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDirection?: SortDirection;
}

export const SortDirection = {
  ASC: 'asc',
  DESC: 'desc',
} as const;
export type SortDirection = (typeof SortDirection)[keyof typeof SortDirection];

export interface PageMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface OffsetPage<T> {
  items: T[];
  meta: PageMeta;
}

export interface CursorPageRequest {
  /** Opaque. Clients must not construct or parse these. */
  cursor?: string;
  limit?: number;
  direction?: SortDirection;
}

export interface CursorPage<T> {
  items: T[];
  /** Null when there is nothing further. */
  nextCursor: string | null;
  hasMore: boolean;
}

/**
 * Clamps client-supplied paging into a safe range.
 *
 * `pageSize` is capped because it is attacker-controlled: an unbounded value
 * turns one request into a full table scan and a multi-megabyte response.
 */
export function normalisePageRequest(request: OffsetPageRequest | undefined): {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
} {
  const page = Math.max(1, Math.floor(request?.page ?? 1));
  const requested = Math.floor(request?.pageSize ?? DEFAULT_PAGE_SIZE);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, requested));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function buildPageMeta(page: number, pageSize: number, totalItems: number): PageMeta {
  const totalPages = pageSize > 0 ? Math.ceil(totalItems / pageSize) : 0;
  return {
    page,
    pageSize,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

export function emptyPage<T>(request?: OffsetPageRequest): OffsetPage<T> {
  const { page, pageSize } = normalisePageRequest(request);
  return { items: [], meta: buildPageMeta(page, pageSize, 0) };
}

/**
 * Restricts sorting to an allow-list.
 *
 * Sort fields reach an ORM's `orderBy`, so accepting an arbitrary string lets a
 * caller order by — and thereby probe — columns that are not part of the API,
 * including ones holding sensitive data. Anything unrecognised falls back to the
 * default rather than erroring, since a bad sort key is not worth failing a
 * request over.
 */
export function resolveSortField<T extends string>(
  requested: string | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  return allowed.includes(requested as T) ? (requested as T) : fallback;
}
