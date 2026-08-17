'use client';

import * as React from 'react';
import {
  createSortedRowModel,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';
import { EmptyState, TableSkeleton } from './feedback';
import { cn } from '../utils/cn';

/**
 * Right-alignment for money and counts, declared on the column.
 *
 * The idiomatic home for this is TanStack's `ColumnMeta`, extended by module
 * augmentation. That is not available here: `ColumnMeta` is declared in
 * `@tanstack/table-core`, which pnpm keeps out of the workspace root as a
 * transitive dependency, so the module cannot be named in a `declare module`.
 *
 * Carried on the column definition instead. It travels with the column either
 * way, which is the property that matters — alignment that lives somewhere else
 * drifts out of step with the column it describes, and a figure column aligned
 * left is genuinely harder to read because the digits stop lining up.
 */
export type DataTableColumn<TRow extends RowData> = ColumnDef<typeof FEATURES, TRow, unknown> & {
  numeric?: boolean;
};

function isNumeric(columnDef: unknown): boolean {
  return (columnDef as { numeric?: boolean } | undefined)?.numeric === true;
}

/**
 * A table built from column definitions rather than hand-written markup.
 *
 * The `Table` primitives underneath are unchanged — this composes them. What it
 * adds is the part every hand-rolled table in this repository re-implements
 * slightly differently: sorting, empty state, loading state, and a consistent
 * answer to "what happens when a cell is null".
 *
 * **Sorting is client-side and therefore only sorts the rows already loaded.**
 * For a paginated server query that is usually wrong — sorting 25 of 4,000 rows
 * by amount tells you the largest of an arbitrary subset. Pass `sorting` and
 * `onSortingChange` and drive it from the query; `manualSorting` then turns the
 * local sort off so the two cannot disagree. Local sorting is the default
 * because reference data that arrives whole is the common case.
 *
 * Pagination is deliberately absent. The API paginates, the query hook holds
 * the page, and a second pagination model inside the table would be a second
 * source of truth about which rows exist.
 *
 * This is TanStack Table **v9**, where features are opt-in: sorting state and
 * methods do not exist until `rowSortingFeature` is registered. The v8
 * `useReactTable` / `getCoreRowModel` shape does not apply.
 */

// Registered once at module scope. Rebuilding this per render would rebuild the
// table's feature set on every keystroke.
const FEATURES = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
});

/** Stable identity for the "no rows" case, so the table is not rebuilt each render. */
const NO_ROWS: readonly never[] = [];

export interface DataTableProps<TRow extends RowData> {
  columns: DataTableColumn<TRow>[];
  data: TRow[] | undefined;
  /** Shows a skeleton instead of an empty table while the first page loads. */
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyIcon?: LucideIcon;
  /** Row click handler. Rows become focusable and keyboard-activatable. */
  onRowClick?: (row: TRow) => void;
  /** Stable row identity, so sorting survives a refetch. */
  getRowId?: (row: TRow) => string;
  sorting?: SortingState;
  onSortingChange?: (sorting: SortingState) => void;
  /** True when the server sorts. Disables the local sort model. */
  manualSorting?: boolean;
  className?: string;
}

export function DataTable<TRow extends RowData>({
  columns,
  data,
  loading = false,
  emptyTitle = 'Nothing to show',
  emptyDescription = 'No records match the current filters.',
  emptyIcon,
  onRowClick,
  getRowId,
  sorting,
  onSortingChange,
  manualSorting = false,
  className,
}: DataTableProps<TRow>) {
  const [localSorting, setLocalSorting] = React.useState<SortingState>([]);

  const controlled = sorting !== undefined;
  const activeSorting = controlled ? sorting : localSorting;

  const rows = (data ?? NO_ROWS) as TRow[];

  const table = useTable({
    features: FEATURES,
    columns,
    data: rows,
    state: { sorting: activeSorting },
    manualSorting,
    getRowId,
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(activeSorting) : updater;
      if (controlled) onSortingChange?.(next);
      else setLocalSorting(next);
    },
  });

  if (loading) {
    return <TableSkeleton rows={6} columns={columns.length} />;
  }

  if (rows.length === 0) {
    return <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <Table className={className}>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {group.headers.map((header) => {
              const sortable = header.column.getCanSort();
              const direction = header.column.getIsSorted();

              return (
                <TableHead
                  key={header.id}
                  numeric={isNumeric(header.column.columnDef)}
                  // Announces the current sort to assistive technology, which a
                  // coloured arrow alone does not.
                  aria-sort={
                    direction === 'asc'
                      ? 'ascending'
                      : direction === 'desc'
                        ? 'descending'
                        : sortable
                          ? 'none'
                          : undefined
                  }
                >
                  {header.isPlaceholder ? null : sortable ? (
                    <button
                      type="button"
                      onClick={header.column.getToggleSortingHandler()}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-sm transition-colors hover:text-foreground',
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      )}
                    >
                      <table.FlexRender header={header} />
                      {direction === 'asc' ? (
                        <ArrowUp className="size-3.5" aria-hidden="true" />
                      ) : direction === 'desc' ? (
                        <ArrowDown className="size-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronsUpDown className="size-3.5 opacity-40" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    <table.FlexRender header={header} />
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        ))}
      </TableHeader>

      <TableBody>
        {table.getRowModel().rows.map((row) => (
          <TableRow
            key={row.id}
            interactive={Boolean(onRowClick)}
            // A clickable row that cannot be reached by keyboard is a control
            // half the users cannot use.
            {...(onRowClick
              ? {
                  tabIndex: 0,
                  role: 'button',
                  onClick: () => onRowClick(row.original),
                  onKeyDown: (event: React.KeyboardEvent) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onRowClick(row.original);
                    }
                  },
                }
              : {})}
          >
            {row.getAllCells().map((cell) => (
              <TableCell key={cell.id} numeric={isNumeric(cell.column.columnDef)}>
                <table.FlexRender cell={cell} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * The column helper, bound to this table's feature set.
 *
 * Exported so screens define columns with the same features the `DataTable`
 * registers. A helper created against a different feature set type-checks and
 * then fails at runtime when it reaches for sorting that is not there.
 */
export { createColumnHelper, tableFeatures } from '@tanstack/react-table';
export { FEATURES as dataTableFeatures };
export type { ColumnDef, SortingState } from '@tanstack/react-table';
