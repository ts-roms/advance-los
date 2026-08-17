'use client';

import * as React from 'react';
import Link from 'next/link';
import { RequestError, useRaiseChangeForApproval } from '@los/api-client';
import type { AdminChangeEntity, AdminChangeOperation } from '@los/shared';
import { z } from 'zod';
import {
  Alert,
  Button,
  Form,
  Input,
  SchemaFormField,
  notify,
  useForm,
  zodResolver,
} from '@los/ui';

/**
 * The reason is the only field this component owns.
 *
 * Stated as a schema rather than an inline length check so the rule lives in
 * one place and the message comes from the same resolver every other field
 * uses. Eight characters is not arbitrary: it is short enough not to obstruct
 * and long enough to rule out "fix" and "asdf", which is what an unconstrained
 * mandatory-reason box collects.
 */
const reasonSchema = z.object({
  changeReason: z
    .string()
    .trim()
    .min(8, 'Give at least a few words — the approver reads this before deciding.')
    .max(500, 'Keep it under 500 characters.'),
});

type ReasonValues = z.infer<typeof reasonSchema>;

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
  const [raisedReference, setRaisedReference] = React.useState<string | null>(null);

  const raise = useRaiseChangeForApproval();
  const pending = raise.isPending;
  const error = raise.error;

  const form = useForm<ReasonValues>({
    resolver: zodResolver(reasonSchema),
    defaultValues: { changeReason: '' },
    // Validates as the user types once they have made a first attempt, rather
    // than on every keystroke from empty — which would show "too short" before
    // anybody had a chance to type anything.
    mode: 'onTouched',
  });

  async function onSubmit(fields: ReasonValues) {
    if (pending) return;

    try {
      const raised = await raise.mutateAsync({
        entity,
        operation,
        targetId,
        proposed: values,
        changeReason: fields.changeReason.trim(),
      });

      // Deliberately does *not* call `onDone` here. Closing the panel on
      // success unmounts this component along with its confirmation, and the
      // administrator is left looking at an unchanged list with no indication
      // that anything happened — which reads as the button having done nothing.
      // Given that the button genuinely does not change the record, that is the
      // worst possible moment to say nothing. The caller closes when the person
      // acknowledges instead.
      setRaisedReference(raised.reference);
      notify.success(`${raised.reference} raised`, 'Awaiting approval. Nothing has changed yet.');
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
    <Form form={form} onSubmit={onSubmit}>
      {children}

      <SchemaFormField
        name="changeReason"
        label="Why is this changing?"
        required
        description="Recorded permanently against the change. The approver reads this before deciding."
      >
        {(field) => (
          <Input
            {...field}
            placeholder="e.g. Joining the credit team from 1 September."
            maxLength={500}
          />
        )}
      </SchemaFormField>

      {error ? (
        <Alert intent="danger" title="Could not raise the change">
          {error.message}
        </Alert>
      ) : null}

      <div className="flex items-center gap-2">
        {/* Not disabled on invalid: a submit that silently does nothing reads as
            a broken button. The resolver blocks it and shows why. */}
        <Button type="submit" loading={pending}>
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
    </Form>
  );
}
