'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  useAdminChange,
  useAdminLookups,
  useApproveChange,
  useRejectChange,
  useWithdrawChange,
  useSession,
} from '@los/api-client';
import {
  ADMIN_CHANGE_ENTITY_LABEL,
  ADMIN_CHANGE_STATUS_PRESENTATION,
  AdminChangeStatus,
} from '@los/shared';
import type { AdminChangeEntity } from '@los/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FieldValue,
  FormField,
  Input,
  Skeleton,
  notify,
} from '@los/ui';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { fieldLabel, fieldValue, formatDateTime, isLongText } from '../../_lib/format';

export default function ChangeDetailPage() {
  const params = useParams<{ id: string }>();
  const change = useAdminChange(params.id ?? null);
  const lookups = useAdminLookups();
  const session = useSession();

  const [note, setNote] = React.useState('');

  /**
   * Which decision is awaiting confirmation.
   *
   * Approving writes to the live configuration in the same moment, and
   * rejecting ends somebody else's request — neither should be one stray click
   * away. The dialog is `AlertDialog` underneath, so an outside click cannot
   * dismiss it into an accidental decision.
   */
  const [confirming, setConfirming] = React.useState<'approve' | 'reject' | 'withdraw' | null>(
    null,
  );

  const approve = useApproveChange(params.id ?? '');
  const reject = useRejectChange(params.id ?? '');
  const withdraw = useWithdrawChange(params.id ?? '');

  /**
   * Resolves a stored id to something readable.
   *
   * A diff line reading `parentBranchId: 01a0…8228 → null` tells an approver
   * nothing. `Head Office → —` tells them a branch is being detached from the
   * hierarchy, which is the thing they are being asked to agree to.
   */
  const resolve = React.useCallback(
    (id: string): string | undefined => {
      const data = lookups.data;
      if (!data) return undefined;
      return (
        data.branches.find((branch) => branch.id === id)?.name ??
        data.products.find((product) => product.id === id)?.name ??
        data.roles.find((role) => role.code === id)?.name
      );
    },
    [lookups.data],
  );

  if (change.isPending) {
    return <Skeleton className="h-96 w-full" />;
  }

  if (change.isError) {
    return (
      <Alert intent="danger" title="Could not load this change">
        {change.error.message}
      </Alert>
    );
  }

  const request = change.data;
  if (!request) return null;

  const permissions = session.data?.permissions ?? [];
  const staffId = session.data?.staffId;

  const presentation = ADMIN_CHANGE_STATUS_PRESENTATION[request.status];
  const awaitingDecision = request.status === AdminChangeStatus.PENDING_APPROVAL;
  const isAuthor = staffId !== undefined && staffId === request.requestedByStaffId;

  // Both halves of the control, reflected in what the screen offers. The API
  // enforces each independently; showing a button that can only 403 is just a
  // worse way of explaining the rule.
  const mayDecide = permissions.includes('admin_change.approve') && awaitingDecision && !isAuthor;
  const mayWithdraw =
    isAuthor &&
    (request.status === AdminChangeStatus.DRAFT ||
      request.status === AdminChangeStatus.PENDING_APPROVAL);

  const decisionError = approve.error ?? reject.error ?? withdraw.error;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/admin/changes"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          <ArrowLeft className="size-4" />
          Change requests
        </Link>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-mono text-lg font-semibold tracking-tight">{request.reference}</h1>
            <Badge intent={presentation.intent}>{presentation.label}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {ADMIN_CHANGE_ENTITY_LABEL[request.entity as AdminChangeEntity]} ·{' '}
            <span className="text-foreground">{request.targetLabel}</span>
            {request.operation === 'CREATE' ? ' · being created' : ''}
          </p>
        </div>
      </div>

      {/* The one thing that must not be missed. A request whose target moved
          after it was raised no longer describes what approving it would do. */}
      {request.drifted.length > 0 ? (
        <Alert intent="danger" title="This record changed after the request was raised">
          {request.drifted.map(fieldLabel).join(', ')} {request.drifted.length === 1 ? 'has' : 'have'}{' '}
          moved since. Approving now would silently revert that. Reject this and raise a new change
          against the current values — the API will refuse it in any case.
        </Alert>
      ) : null}

      {request.warnings.length > 0 ? (
        <Alert intent="warning" title="Segregation of duties">
          <ul className="list-inside list-disc space-y-1">
            {request.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            What changes
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {request.changes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing differs from the record as it stands.
            </p>
          ) : (
            <dl className="flex flex-col divide-y divide-border">
              {request.changes.map((entry) => (
                <div key={entry.field} className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[12rem_1fr]">
                  <dt className="text-sm font-medium">{fieldLabel(entry.field)}</dt>
                  <dd className="text-sm">
                    {isLongText(entry.from) || isLongText(entry.to) ? (
                      <div className="flex flex-col gap-2">
                        <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs text-muted-foreground line-through">
                          {fieldValue(entry.from, resolve)}
                        </pre>
                        <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-success-subtle p-3 text-xs">
                          {fieldValue(entry.to, resolve)}
                        </pre>
                      </div>
                    ) : (
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-muted-foreground line-through">
                          {fieldValue(entry.from, resolve)}
                        </span>
                        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="font-medium">{fieldValue(entry.to, resolve)}</span>
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Why
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm">{request.changeReason}</p>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FieldValue label="Raised by">{request.requestedByName ?? '—'}</FieldValue>
            <FieldValue label="Raised">{formatDateTime(request.requestedAt)}</FieldValue>
            <FieldValue label="Submitted">{formatDateTime(request.submittedAt)}</FieldValue>
            <FieldValue label="Decided by">{request.decidedByName ?? '—'}</FieldValue>
          </div>

          {request.decisionNote ? (
            <FieldValue label="Decision note">{request.decisionNote}</FieldValue>
          ) : null}

          {request.appliedAt ? (
            <FieldValue label="Applied" hint="When the write actually reached the record.">
              {formatDateTime(request.appliedAt)}
            </FieldValue>
          ) : null}
        </CardContent>
      </Card>

      {decisionError ? (
        <Alert intent="danger" title="Could not record that decision">
          {decisionError.message}
        </Alert>
      ) : null}

      {mayDecide ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Your decision
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FormField
              label="Note"
              htmlFor="decision-note"
              description="Required to reject. Recorded against the change either way."
            >
              <Input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="e.g. Confirmed against the joiner form."
                maxLength={500}
              />
            </FormField>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={reject.isPending || approve.isPending || request.drifted.length > 0}
                onClick={() => setConfirming('approve')}
              >
                Approve and apply
              </Button>
              <Button
                variant="destructive"
                disabled={approve.isPending || reject.isPending || note.trim().length < 4}
                onClick={() => setConfirming('reject')}
              >
                Reject
              </Button>
              <p className="text-xs text-muted-foreground">
                Approving writes this to the live configuration immediately.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {awaitingDecision && isAuthor ? (
        <Alert intent="info" title="Waiting on somebody else">
          You raised this, so you cannot decide it. A Risk or Compliance officer has to approve it
          before it takes effect.
        </Alert>
      ) : null}

      {mayWithdraw ? (
        <div>
          <Button variant="ghost" onClick={() => setConfirming('withdraw')}>
            Withdraw this request
          </Button>
        </div>
      ) : null}

      {/* The dialog stays open, with the button in a loading state, until the
          request actually resolves. Closing on click would show a decision the
          server has not agreed to yet. */}
      <ConfirmDialog
        open={confirming === 'approve'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={`Approve ${request.reference}?`}
        description="This writes the change to the live configuration immediately and cannot be undone. Reversing it means raising a new change and having somebody else approve that."
        confirmLabel="Approve and apply"
        loading={approve.isPending}
        onConfirm={() =>
          approve.mutate(
            { note: note.trim() || undefined },
            {
              onSuccess: () => {
                setConfirming(null);
                notify.success(
                  `${request.reference} applied`,
                  `${ADMIN_CHANGE_ENTITY_LABEL[request.entity as AdminChangeEntity]} · ${request.targetLabel}`,
                );
              },
              // Left open on failure so the error below is read in context
              // rather than appearing on a screen the user has moved past.
              onError: () => setConfirming(null),
            },
          )
        }
      >
        <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
          <p className="font-medium">{request.targetLabel}</p>
          <p className="mt-1 text-muted-foreground">
            {request.changes.length} {request.changes.length === 1 ? 'field' : 'fields'} change ·
            raised by {request.requestedByName ?? 'unknown'}
          </p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirming === 'reject'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={`Reject ${request.reference}?`}
        description="Nothing is written to the record. The person who raised it will see your note and can raise a new change."
        confirmLabel="Reject"
        intent="destructive"
        loading={reject.isPending}
        onConfirm={() =>
          reject.mutate(
            { note: note.trim() },
            {
              onSuccess: () => {
                setConfirming(null);
                notify.info(`${request.reference} rejected`, note.trim());
              },
              onError: () => setConfirming(null),
            },
          )
        }
      />

      <ConfirmDialog
        open={confirming === 'withdraw'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={`Withdraw ${request.reference}?`}
        description="It leaves the approval queue and nothing is applied. You can raise the change again afterwards."
        confirmLabel="Withdraw"
        intent="destructive"
        loading={withdraw.isPending}
        onConfirm={() =>
          withdraw.mutate(undefined, {
            onSuccess: () => {
              setConfirming(null);
              notify.info(`${request.reference} withdrawn`);
            },
            onError: () => setConfirming(null),
          })
        }
      />
    </div>
  );
}
