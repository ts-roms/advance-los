'use client';

import * as React from 'react';
import Link from 'next/link';
import { useApplicationQueue, useProducts, useSession } from '@los/api-client';
import {
  Alert,
  ApplicationStatusBadge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  MoneyDisplay,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
} from '@los/ui';
import { Inbox, Search } from 'lucide-react';
import type { CurrencyCode } from '@los/shared';

/**
 * Named filters over the status set.
 *
 * A queue is worked by stage, not by individual status, and expecting an
 * officer to remember that "in credit" means three statuses is how a file gets
 * missed. The mapping lives here rather than in the API so a portal can offer a
 * different grouping without a deployment on both sides.
 */
const STAGES = [
  { value: '', label: 'All open' },
  { value: 'DRAFT', label: 'Drafts' },
  { value: 'SUBMITTED,UNDER_REVIEW,PENDING_DOCUMENTS', label: 'Intake' },
  { value: 'CREDIT_ASSESSMENT,PENDING_APPROVAL', label: 'Credit' },
  { value: 'APPROVED,OFFER_ACCEPTED,CONTRACT_SIGNED', label: 'To book' },
  { value: 'DISBURSED', label: 'Disbursed' },
  { value: 'REJECTED,CANCELLED,EXPIRED', label: 'Closed' },
] as const;

const ASSIGNMENTS = [
  { value: '', label: 'Anyone' },
  { value: 'me', label: 'Assigned to me' },
  { value: 'UNASSIGNED', label: 'Unassigned' },
];

export default function QueuePage() {
  const session = useSession();
  const products = useProducts();

  const [stage, setStage] = React.useState('');
  const [assignment, setAssignment] = React.useState('');
  const [productCode, setProductCode] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [page, setPage] = React.useState(1);

  // Debounced so a filter bar does not fire a request per keystroke. 300ms is
  // long enough to coalesce typing and short enough not to feel laggy.
  const [debouncedSearch, setDebouncedSearch] = React.useState('');
  React.useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Any filter change invalidates the current page number: staying on page 4 of
  // a result set that now has one page shows an empty table that looks broken.
  React.useEffect(() => {
    setPage(1);
  }, [stage, assignment, productCode, debouncedSearch]);

  const queue = useApplicationQueue({
    status: stage || undefined,
    assignment: assignment || undefined,
    productCode: productCode || undefined,
    q: debouncedSearch || undefined,
    page,
    pageSize: 25,
  });

  const canRead = session.data?.permissions?.includes('application.read') ?? false;

  if (!canRead) {
    return (
      <Alert intent="warning" title="No access to the work queue">
        Your role does not include permission to read applications.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Work queue</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Oldest submissions first. Only applications in branches you can see.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 py-4">
          <div className="min-w-56 flex-1">
            <label htmlFor="queue-search" className="mb-1.5 block text-xs font-medium">
              Search
            </label>
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="queue-search"
                className="pl-9"
                placeholder="Application number or applicant name"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>

          <div className="w-44">
            <label htmlFor="queue-stage" className="mb-1.5 block text-xs font-medium">
              Stage
            </label>
            <Select
              id="queue-stage"
              options={STAGES.map((item) => ({ value: item.value, label: item.label }))}
              value={stage}
              onChange={(event) => setStage(event.target.value)}
            />
          </div>

          <div className="w-44">
            <label htmlFor="queue-product" className="mb-1.5 block text-xs font-medium">
              Product
            </label>
            <Select
              id="queue-product"
              placeholder="Any product"
              options={(products.data?.items ?? []).map((product) => ({
                value: product.code,
                label: product.name,
              }))}
              value={productCode}
              onChange={(event) => setProductCode(event.target.value)}
            />
          </div>

          <div className="w-44">
            <label htmlFor="queue-assignment" className="mb-1.5 block text-xs font-medium">
              Assignment
            </label>
            <Select
              id="queue-assignment"
              options={ASSIGNMENTS}
              value={assignment}
              onChange={(event) => setAssignment(event.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {queue.isError ? (
        <Alert intent="danger" title="Could not load the queue">
          {queue.error.message}
        </Alert>
      ) : null}

      {queue.isPending ? (
        <Card>
          <CardContent className="py-4">
            <TableSkeleton rows={6} columns={6} />
          </CardContent>
        </Card>
      ) : null}

      {queue.data && queue.data.items.length === 0 ? (
        <EmptyState
          icon={<Inbox className="size-6" />}
          title="Nothing in this queue"
          description={
            debouncedSearch || stage || productCode || assignment
              ? 'No application matches these filters. Try widening them.'
              : 'Applications appear here as they are created and submitted.'
          }
        />
      ) : null}

      {queue.data && queue.data.items.length > 0 ? (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Application</TableHead>
                  <TableHead>Applicant</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead numeric>Amount</TableHead>
                  <TableHead numeric>Term</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Assigned</TableHead>
                  <TableHead>Submitted</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {queue.data.items.map((row) => (
                  <TableRow key={row.id} interactive>
                    <TableCell className="font-medium">
                      {/* The link wraps the cell content rather than the row:
                          a clickable <tr> cannot be reached by keyboard or
                          opened in a new tab. */}
                      <Link
                        href={`/applications/${row.id}`}
                        className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {row.applicationNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{row.applicantName ?? '—'}</TableCell>
                    <TableCell className="text-muted-foreground">{row.productName}</TableCell>
                    <TableCell numeric>
                      <MoneyDisplay value={{ amount: row.requestedAmount, currency: row.currency as CurrencyCode }} display="none" />
                    </TableCell>
                    <TableCell numeric className="text-muted-foreground">
                      {row.requestedTermMonths} mo
                    </TableCell>
                    <TableCell>
                      <ApplicationStatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {row.assignedToName ?? 'Unassigned'}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {row.submittedAt ? formatDate(row.submittedAt) : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {queue.data && queue.data.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <p className="text-muted-foreground">
            Page {queue.data.page} of {queue.data.totalPages} · {queue.data.total} application
            {queue.data.total === 1 ? '' : 's'}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={queue.data.page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={queue.data.page >= queue.data.totalPages}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-PH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
