'use client';

import * as React from 'react';
import Link from 'next/link';
import { RequestError, useRaiseChangeForApproval } from '@los/api-client';
import type { AdminChangeEntity, AdminChangeOperation } from '@los/shared';
import { Alert, Button, FormField, Input } from '@los/ui';

export interface ProposeChangeProps {
  entity: AdminChangeEntity;
  operation: AdminChangeOperation;
  targetId?: string;
  /** The proposed values. Only the administered fields are read from it. */
  values: Record<string, unknown>;
  /** Rendered above the reason. The caller owns the fields; this owns the flow. */
  children: React.ReactNode;
  /** Per-field messages from the server, so a rejection lands on the right input. */
  onFieldErrors?: (errors: Record<string, string>) => void;
  onDone?: () => void;
  onCancel?: () => void;
  submitLabel?: string;
}

/**
 * The one way anything in administration gets changed.
 *
 * Every screen composes its own fields and hands the values here. What this owns
 * is the part that must not vary: a mandatory reason, and the fact that pressing
 * the button does not change anything — it raises a request that somebody else
 * has to approve.
 *
 * That last point is worth stating in the interface rather than leaving to be
 * discovered. An administrator who believes they have just renamed a branch, and
 * finds three days later that they have not, will reasonably conclude the
 * software is broken. So the button says what it does, and the confirmation says
 * what happens next.
 */
export function ProposeChange({
  entity,
  operation,
  targetId,
  values,
  children,
  onFieldErrors,
  onDone,
  onCancel,
  submitLabel = 'Submit for approval',
}: ProposeChangeProps) {
  const [reason, setReason] = React.useState('');
  const [raisedReference, setRaisedReference] = React.useState<string | null>(null);

  const raise = useRaiseChangeForApproval();

  const pending = raise.isPending;
  const error = raise.error;

  const reasonTooShort = reason.trim().length > 0 && reason.trim().length < 8;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;

    try {
      const raised = await raise.mutateAsync({
        entity,
        operation,
        targetId,
        proposed: values,
        changeReason: reason.trim(),
      });

      // Deliberately does *not* call `onDone` here. Closing the panel on
      // success unmounts this component along with its confirmation, and the
      // administrator is left looking at an unchanged list with no indication
      // that anything happened — which reads as the button having done nothing.
      // Given that the button genuinely does not change the record, that is the
      // worst possible moment to say nothing. The caller closes when the person
      // acknowledges instead.
      setRaisedReference(raised.reference);
    } catch (caught) {
      // A validation rejection carries per-field messages. Handing them back
      // lets the caller attach each to the input it belongs to rather than
      // showing one banner listing everything. The mutation keeps the error for
      // the banner either way, so nothing is swallowed here.
      if (caught instanceof RequestError) {
        onFieldErrors?.(caught.fieldErrors());
      }
    }
  }

  if (raisedReference) {
    return (
      <div className="flex flex-col items-start gap-3">
        <Alert intent="success" title={`${raisedReference} is awaiting approval`}>
          Nothing has changed yet. A Risk or Compliance officer has to approve this before it takes
          effect — you can follow it under Change requests.
        </Alert>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/changes">View the queue</Link>
          </Button>
          {onDone ? (
            <Button variant="ghost" size="sm" onClick={onDone}>
              Close
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {children}

      <FormField
        label="Why is this changing?"
        htmlFor="change-reason"
        required
        description="Recorded permanently against the change. The approver reads this before deciding."
        error={reasonTooShort ? 'Give at least a few words.' : undefined}
      >
        <Input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="e.g. Joining the credit team from 1 September."
          maxLength={500}
        />
      </FormField>

      {error ? (
        <Alert intent="danger" title="Could not raise the change">
          {error.message}
        </Alert>
      ) : null}

      <div className="flex items-center gap-2">
        <Button type="submit" loading={pending} disabled={reason.trim().length < 8}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        ) : null}
        <p className="text-xs text-muted-foreground">
          This does not change anything on its own.
        </p>
      </div>
    </form>
  );
}
