'use client';

import * as React from 'react';
import { useAuditActions, useAuditLog } from '@los/api-client';
import type { AuditRowResponse } from '@los/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
} from '@los/ui';
import { ScrollText } from 'lucide-react';
import { AdminPageHeader } from '../_components/page-header';
import { RequiresPermission } from '../_components/no-access';
import { fieldLabel, formatDateTime } from '../_lib/format';

export default function AuditPage() {
  return (
    <RequiresPermission subject="the audit log" anyOf={['audit.read']}>
      <AuditLog />
    </RequiresPermission>
  );
}

function AuditLog() {
  const [action, setAction] = React.useState('');
  const [entityType, setEntityType] = React.useState('');
  const [from, setFrom] = React.useState('');
  const [page, setPage] = React.useState(1);

  const actions = useAuditActions();
  const entries = useAuditLog({
    action: action || undefined,
    entityType: entityType || undefined,
    // The API takes an inclusive lower bound; a date input gives midnight local.
    from: from ? new Date(from).toISOString() : undefined,
    page,
  });

  const actionOptions = [
    { value: '', label: 'Any action' },
    ...(actions.data?.items ?? []).map((code) => ({ value: code, label: code })),
  ];

  const entityOptions = [
    { value: '', label: 'Anything' },
    ...[...new Set((entries.data?.items ?? []).map((row) => row.entityType))]
      .sort()
      .map((type) => ({ value: type, label: type })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Audit log"
        description="Who did what, when, from where, and what it looked like before and after. Append-only in the database — nothing here can be edited or removed by anybody, including whoever wrote it."
      />

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Action</span>
          <Select
            className="w-56"
            options={actionOptions}
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Concerning</span>
          <Select
            className="w-52"
            options={entityOptions}
            value={entityType}
            onChange={(event) => {
              setEntityType(event.target.value);
              setPage(1);
            }}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Since</span>
          <Input
            type="date"
            className="w-44"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>

      {entries.isError ? (
        <Alert intent="danger" title="Could not load the audit log">
          {entries.error.message}
        </Alert>
      ) : null}

      <Card>
        <CardContent className="p-0">
          {entries.isPending ? (
            <TableSkeleton rows={8} columns={5} />
          ) : entries.data && entries.data.items.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title="Nothing recorded"
              description="No audit entries match these filters."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>What changed</TableHead>
                  <TableHead>Why</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.data?.items.map((entry) => <AuditRow key={entry.id} entry={entry} />)}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {entries.data && entries.data.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Page {entries.data.page} of {entries.data.totalPages} · {entries.data.total} entries
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= entries.data.totalPages}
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

function AuditRow({ entry }: { entry: AuditRowResponse }) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <TableRow interactive>
        <TableCell className="whitespace-nowrap text-muted-foreground">
          {formatDateTime(entry.occurredAt)}
        </TableCell>
        <TableCell>
          <button
            type="button"
            onClick={() => setOpen((current) => !current)}
            className="font-mono text-xs underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {entry.action}
          </button>
          <span className="block text-xs text-muted-foreground">{entry.entityType}</span>
        </TableCell>
        <TableCell>
          {entry.actorName ?? <span className="text-muted-foreground">system</span>}
          {entry.actorRole ? (
            <span className="block text-xs text-muted-foreground">{entry.actorRole}</span>
          ) : null}
        </TableCell>
        <TableCell>
          <span className="flex flex-wrap gap-1">
            {entry.changedFields.length === 0 ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              entry.changedFields.map((field) => (
                <Badge key={field} intent="neutral">
                  {fieldLabel(field)}
                </Badge>
              ))
            )}
          </span>
        </TableCell>
        <TableCell className="max-w-xs truncate text-muted-foreground" title={entry.reason ?? ''}>
          {entry.reason ?? '—'}
        </TableCell>
      </TableRow>

      {open ? (
        <TableRow>
          <TableCell colSpan={5} className="bg-muted/40 p-6">
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Before</p>
                <pre className="overflow-x-auto rounded-md bg-card p-3 text-xs">
                  {entry.beforeState ? JSON.stringify(entry.beforeState, null, 2) : '—'}
                </pre>
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">After</p>
                <pre className="overflow-x-auto rounded-md bg-card p-3 text-xs">
                  {entry.afterState ? JSON.stringify(entry.afterState, null, 2) : '—'}
                </pre>
              </div>
            </div>
            <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Channel</dt>
                <dd>{entry.channel ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">IP address</dt>
                <dd className="font-mono">{entry.ipAddress ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Record</dt>
                <dd className="truncate font-mono" title={entry.entityId}>
                  {entry.entityId}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Trace</dt>
                <dd className="truncate font-mono" title={entry.correlationId ?? ''}>
                  {entry.correlationId ?? '—'}
                </dd>
              </div>
            </dl>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
