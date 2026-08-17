'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAdminChanges } from '@los/api-client';
import type { AdminChangeRowResponse } from '@los/api-client';
import {
  ADMIN_CHANGE_ENTITY_LABEL,
  ADMIN_CHANGE_STATUS_PRESENTATION,
  AdminChangeStatus,
} from '@los/shared';
import type { AdminChangeEntity } from '@los/shared';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  DataTable,
  Select,
  type DataTableColumn,
} from '@los/ui';
import { ClipboardCheck } from 'lucide-react';
import { AdminPageHeader } from '../_components/page-header';
import { RequiresPermission, usePermissions } from '../_components/no-access';
import { formatDateTime } from '../_lib/format';

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  ...Object.entries(ADMIN_CHANGE_STATUS_PRESENTATION).map(([value, presentation]) => ({
    value,
    label: presentation.label,
  })),
];

const ENTITY_OPTIONS = [
  { value: '', label: 'Anything' },
  ...Object.entries(ADMIN_CHANGE_ENTITY_LABEL).map(([value, label]) => ({ value, label })),
];

/**
 * Columns, defined once at module scope.
 *
 * Rebuilding these inside the component would give the table a new column set
 * on every keystroke in the filter box, discarding its sort state with it.
 *
 * Sorting here is local and that is correct: the API returns one page and the
 * queue is worked from the front, so sorting the page you are looking at is the
 * intended behaviour rather than a compromise. If this ever paginates deeply,
 * `manualSorting` and a server sort are the fix — sorting 25 of 4,000 rows by
 * date would otherwise quietly mean "the oldest of an arbitrary subset".
 */
const columns: DataTableColumn<AdminChangeRowResponse>[] = [
  {
    id: 'reference',
    accessorKey: 'reference',
    header: 'Reference',
    cell: ({ row }) => (
      <Link
        href={`/admin/changes/${row.original.id}`}
        // Stops the row's own click handler firing as well, which would
        // navigate twice and push two history entries.
        onClick={(event) => event.stopPropagation()}
        className="font-mono text-xs underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {row.original.reference}
      </Link>
    ),
  },
  {
    id: 'concerning',
    accessorFn: (row) => row.targetLabel,
    header: 'Concerning',
    cell: ({ row }) => (
      <>
        <span className="text-muted-foreground">
          {ADMIN_CHANGE_ENTITY_LABEL[row.original.entity as AdminChangeEntity]}
        </span>
        <span className="ml-2">{row.original.targetLabel}</span>
        {row.original.operation === 'CREATE' ? (
          <Badge intent="info" className="ml-2">
            new
          </Badge>
        ) : null}
      </>
    ),
  },
  {
    id: 'status',
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => (
      <Badge intent={ADMIN_CHANGE_STATUS_PRESENTATION[row.original.status].intent}>
        {ADMIN_CHANGE_STATUS_PRESENTATION[row.original.status].label}
      </Badge>
    ),
  },
  {
    id: 'reason',
    accessorKey: 'changeReason',
    header: 'Reason',
    enableSorting: false,
    cell: ({ row }) => (
      <span
        className="block max-w-xs truncate text-muted-foreground"
        title={row.original.changeReason}
      >
        {row.original.changeReason}
      </span>
    ),
  },
  {
    id: 'requestedBy',
    accessorFn: (row) => row.requestedByName ?? '',
    header: 'Raised by',
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.original.requestedByName ?? '—'}</span>
    ),
  },
  {
    id: 'requestedAt',
    accessorKey: 'requestedAt',
    header: 'Raised',
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-muted-foreground">
        {formatDateTime(row.original.requestedAt)}
      </span>
    ),
  },
];

export default function ChangeQueuePage() {
  return (
    <RequiresPermission
      subject="change requests"
      anyOf={[
        'admin_change.approve',
        'user.manage',
        'role.manage',
        'branch.manage',
        'approval_matrix.manage',
        'notification_template.manage',
      ]}
    >
      <ChangeQueue />
    </RequiresPermission>
  );
}

function ChangeQueue() {
  const router = useRouter();
  const permissions = usePermissions();
  const isApprover = permissions.includes('admin_change.approve');

  // The approver's default view is what needs deciding; the administrator's is
  // everything, because theirs is mostly already decided and they are looking
  // for what happened to it.
  const [status, setStatus] = React.useState(
    isApprover ? AdminChangeStatus.PENDING_APPROVAL : '',
  );
  const [entity, setEntity] = React.useState('');
  const [mine, setMine] = React.useState(false);

  const changes = useAdminChanges({
    status: status || undefined,
    entity: entity || undefined,
    mine: mine || undefined,
  });

  const pendingCount = changes.data?.items.filter(
    (row) => row.status === AdminChangeStatus.PENDING_APPROVAL,
  ).length;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Change requests"
        description={
          isApprover
            ? 'Every change to platform configuration waits here for someone other than its author. Approving one applies it immediately.'
            : 'Changes you and others have raised. Nothing here takes effect until a Risk or Compliance officer approves it.'
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Status</span>
          <Select
            className="w-48"
            options={STATUS_OPTIONS}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Concerning</span>
          <Select
            className="w-52"
            options={ENTITY_OPTIONS}
            value={entity}
            onChange={(event) => setEntity(event.target.value)}
          />
        </label>

        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            className="size-4 rounded border-input"
            checked={mine}
            onChange={(event) => setMine(event.target.checked)}
          />
          Only mine
        </label>
      </div>

      {isApprover && pendingCount ? (
        <Alert intent="warning" title={`${pendingCount} waiting on you`}>
          Each of these is frozen until you decide it. Read the diff before approving — approving
          applies it to the live configuration in the same moment.
        </Alert>
      ) : null}

      {changes.isError ? (
        <Alert intent="danger" title="Could not load the queue">
          {changes.error.message}
        </Alert>
      ) : null}

      <Card>
        <CardContent className="p-0">
          <DataTable
            columns={columns}
            data={changes.data?.items}
            loading={changes.isPending}
            getRowId={(row) => row.id}
            emptyIcon={ClipboardCheck}
            emptyTitle="Nothing here"
            emptyDescription={
              mine
                ? 'You have not raised any changes matching these filters.'
                : 'No change requests match these filters.'
            }
            onRowClick={(row) => router.push(`/admin/changes/${row.id}`)}
          />
        </CardContent>
      </Card>
    </div>
  );
}
