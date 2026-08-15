'use client';

import * as React from 'react';
import Link from 'next/link';
import { useLoanList, useSession } from '@los/api-client';
import {
  Alert,
  Badge,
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
import { Banknote, Search } from 'lucide-react';
import type { CurrencyCode } from '@los/shared';

const STATUSES = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING_DISBURSEMENT', label: 'Awaiting disbursement' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'WRITTEN_OFF', label: 'Written off' },
  { value: 'RESTRUCTURED', label: 'Restructured' },
];

/** Loan status maps onto the badge palette; overdue and written-off are not the same problem. */
function statusIntent(status: string) {
  switch (status) {
    case 'ACTIVE':
      return 'success' as const;
    case 'OVERDUE':
      return 'warning' as const;
    case 'WRITTEN_OFF':
      return 'danger' as const;
    case 'PENDING_DISBURSEMENT':
      return 'info' as const;
    default:
      return 'neutral' as const;
  }
}

export default function LoansPage() {
  const session = useSession();
  const [status, setStatus] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [page, setPage] = React.useState(1);

  const [debouncedSearch, setDebouncedSearch] = React.useState('');
  React.useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  React.useEffect(() => {
    setPage(1);
  }, [status, debouncedSearch]);

  const loans = useLoanList({
    status: status || undefined,
    q: debouncedSearch || undefined,
    page,
    pageSize: 25,
  });

  if (!(session.data?.permissions?.includes('loan.read') ?? false)) {
    return (
      <Alert intent="warning" title="No access to loans">
        Your role does not include permission to read loan accounts.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Loans</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Booked accounts. Balances shown are the cached figures, refreshed on every posting.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 py-4">
          <div className="min-w-56 flex-1">
            <label htmlFor="loan-search" className="mb-1.5 block text-xs font-medium">
              Search
            </label>
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="loan-search"
                className="pl-9"
                placeholder="Loan number or borrower name"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div className="w-52">
            <label htmlFor="loan-status" className="mb-1.5 block text-xs font-medium">
              Status
            </label>
            <Select
              id="loan-status"
              options={STATUSES}
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {loans.isError ? (
        <Alert intent="danger" title="Could not load loans">
          {loans.error.message}
        </Alert>
      ) : null}

      {loans.isPending ? (
        <Card>
          <CardContent className="py-4">
            <TableSkeleton rows={5} columns={6} />
          </CardContent>
        </Card>
      ) : null}

      {loans.data && loans.data.items.length === 0 ? (
        <EmptyState
          icon={<Banknote className="size-6" />}
          title="No loans yet"
          description="A loan account appears here once a signed contract is booked."
        />
      ) : null}

      {loans.data && loans.data.items.length > 0 ? (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Loan</TableHead>
                  <TableHead>Borrower</TableHead>
                  <TableHead numeric>Principal</TableHead>
                  <TableHead numeric>Outstanding</TableHead>
                  <TableHead numeric>Instalment</TableHead>
                  <TableHead numeric>DPD</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Maturity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loans.data.items.map((loan) => (
                  <TableRow key={loan.id} interactive>
                    <TableCell className="font-medium">
                      <Link
                        href={`/loans/${loan.id}`}
                        className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {loan.loanNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{loan.borrowerName}</TableCell>
                    <TableCell numeric>
                      <MoneyDisplay value={{ amount: loan.principal, currency: loan.currency as CurrencyCode }} display="none" />
                    </TableCell>
                    <TableCell numeric>
                      <MoneyDisplay value={{ amount: loan.principalBalance, currency: loan.currency as CurrencyCode }} display="none" />
                    </TableCell>
                    <TableCell numeric className="text-muted-foreground">
                      <MoneyDisplay value={{ amount: loan.instalment, currency: loan.currency as CurrencyCode }} display="none" />
                    </TableCell>
                    <TableCell numeric className={loan.daysPastDue > 0 ? 'font-medium text-danger' : 'text-muted-foreground'}>
                      {loan.daysPastDue}
                    </TableCell>
                    <TableCell>
                      <Badge intent={statusIntent(loan.status)}>
                        {loan.status.toLowerCase().replace(/_/g, ' ')}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{loan.maturityDate ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {loans.data && loans.data.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <p className="text-muted-foreground">
            Page {loans.data.page} of {loans.data.totalPages} · {loans.data.total} loans
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={loans.data.page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={loans.data.page >= loans.data.totalPages}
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
