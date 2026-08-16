'use client';

import * as React from 'react';
import Link from 'next/link';
import { useCollectionsQueue, useSession } from '@los/api-client';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  EmptyState,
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
import type { CurrencyCode } from '@los/shared';
import { PhoneCall } from 'lucide-react';

const ASSIGNMENTS = [
  { value: '', label: 'Anyone' },
  { value: 'me', label: 'Assigned to me' },
  { value: 'UNASSIGNED', label: 'Unassigned' },
];

const STATUSES = [
  { value: '', label: 'Open and promised' },
  { value: 'OPEN', label: 'Open' },
  { value: 'PROMISED', label: 'Promise outstanding' },
  { value: 'CURED', label: 'Cured' },
];

export default function CollectionsPage() {
  const session = useSession();
  const [assignment, setAssignment] = React.useState('');
  const [status, setStatus] = React.useState('');

  const queue = useCollectionsQueue({
    assignment: assignment || undefined,
    status: status || undefined,
  });

  if (!(session.data?.permissions?.includes('collection.read') ?? false)) {
    return (
      <Alert intent="warning" title="No access to collections">
        Your role does not include permission to read collection cases.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Collections</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Worst first, then by the oldest promise — so a broken commitment comes ahead of an
          account nobody has called.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 py-4">
          <div className="w-52">
            <label htmlFor="assignment" className="mb-1.5 block text-xs font-medium">
              Assignment
            </label>
            <Select
              id="assignment"
              options={ASSIGNMENTS}
              value={assignment}
              onChange={(event) => setAssignment(event.target.value)}
            />
          </div>
          <div className="w-52">
            <label htmlFor="status" className="mb-1.5 block text-xs font-medium">
              Status
            </label>
            <Select
              id="status"
              options={STATUSES}
              value={status}
              onChange={(event) => setStatus(event.target.value)}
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
            <TableSkeleton rows={5} columns={6} />
          </CardContent>
        </Card>
      ) : null}

      {queue.data?.items.length === 0 ? (
        <EmptyState
          icon={PhoneCall}
          title="Nothing to collect"
          description="Cases open automatically when a loan falls into arrears, and close when it is brought up to date."
        />
      ) : null}

      {queue.data && queue.data.items.length > 0 ? (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Case</TableHead>
                  <TableHead>Borrower</TableHead>
                  <TableHead numeric>DPD</TableHead>
                  <TableHead numeric>Overdue</TableHead>
                  <TableHead>Promise</TableHead>
                  <TableHead>Last contact</TableHead>
                  <TableHead>Assigned</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {queue.data.items.map((row) => (
                  <TableRow key={row.id} interactive>
                    <TableCell className="font-medium">
                      <Link
                        href={`/collections/${row.id}`}
                        className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {row.caseNumber}
                      </Link>
                      <div className="text-xs text-muted-foreground">{row.loanNumber}</div>
                    </TableCell>
                    <TableCell>
                      {row.borrowerName}
                      <div className="text-xs text-muted-foreground">{row.mobileNumber}</div>
                    </TableCell>
                    {/* Coloured by severity, because a queue of a hundred rows is
                        scanned, not read. */}
                    <TableCell
                      numeric
                      className={row.daysPastDue > 90 ? 'font-medium text-danger' : 'font-medium'}
                    >
                      {row.daysPastDue}
                    </TableCell>
                    <TableCell numeric>
                      <MoneyDisplay
                        value={{ amount: row.amountOverdue, currency: row.currency as CurrencyCode }}
                        display="none"
                      />
                    </TableCell>
                    <TableCell>
                      {row.promisedDate ? (
                        <Badge intent={row.promiseBroken ? 'danger' : 'pending'} size="sm">
                          {row.promiseBroken ? 'broken' : row.promisedDate}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {row.lastActivity
                        ? `${row.lastActivity.type.toLowerCase().replace(/_/g, ' ')} · ${formatDate(row.lastActivity.at)}`
                        : 'Not yet contacted'}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {row.assignedToStaffId ? 'Assigned' : 'Unassigned'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short' });
}
