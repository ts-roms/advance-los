'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  useAcceptOffer,
  useApprovalAction,
  useAssess,
  useSignContract,
  type ApplicationResponse,
  type PendingApprovalResponse,
  type RequestError,
} from '@los/api-client';
import { Alert, Button, Card, CardContent, FormField, Input } from '@los/ui';
import { FileSignature, Gavel, HandCoins, ScanLine } from 'lucide-react';

interface ActionBarProps {
  application: ApplicationResponse;
  permissions: readonly string[];
  pending: PendingApprovalResponse | null;
}

/**
 * The acts available on an application, right now.
 *
 * Availability is derived from status and from what the API has already
 * created — a contract exists, a loan is booked — rather than from a flag the
 * client maintains. The API decides for real; this only avoids offering a
 * button that is certain to 409.
 *
 * Permissions hide an action rather than disabling it. A disabled control an
 * officer can never enable is an invitation to ask why, and the honest answer
 * ("your role cannot do this") is better served by the action simply not being
 * part of their screen.
 */
export function ActionBar({ application, permissions, pending }: ActionBarProps) {
  const router = useRouter();
  const can = (permission: string) => permissions.includes(permission);

  const assess = useAssess(application.id);
  const act = useApprovalAction(application.id);
  const acceptOffer = useAcceptOffer(application.id);
  const signContract = useSignContract(application.id);

  const [signatory, setSignatory] = React.useState('');
  const [comment, setComment] = React.useState('');
  const [rejecting, setRejecting] = React.useState(false);

  const status = application.status;

  const showAssess =
    can('credit.assess') && ['SUBMITTED', 'UNDER_REVIEW', 'MANUAL_REVIEW'].includes(status);
  const showApproval = can('approval.act') && pending !== null && status === 'PENDING_APPROVAL';
  const showAccept = can('application.update') && status === 'APPROVED' && !application.contract;
  const showSign =
    can('application.update') &&
    application.contract !== null &&
    application.contract !== undefined &&
    !application.loanAccount;

  const error: RequestError | null =
    assess.error ?? act.error ?? acceptOffer.error ?? signContract.error ?? null;

  const nothingToDo = !showAssess && !showApproval && !showAccept && !showSign;

  if (nothingToDo && !error) {
    return null;
  }

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      {error ? (
        <Alert intent="danger" title="That action did not go through">
          {error.message}
        </Alert>
      ) : null}

      {showAssess ? (
        <Button
          loading={assess.isPending}
          loadingText="Running assessment"
          onClick={() => assess.mutate()}
        >
          <ScanLine className="size-4" />
          Run credit assessment
        </Button>
      ) : null}

      {showApproval ? (
        <Card>
          <CardContent className="flex flex-col gap-3 py-4">
            <p className="text-sm text-muted-foreground">
              Approval {pending.receivedApprovals + 1} of {pending.requiredApprovals}, requires{' '}
              {pending.requiredRoleCode}.
            </p>

            <FormField
              label={rejecting ? 'Reason for rejection' : 'Comment'}
              htmlFor="approval-comment"
              required={rejecting}
              description={
                rejecting
                  ? 'Recorded against your name on the approval chain.'
                  : 'Optional. Recorded against your name.'
              }
            >
              <Input
                id="approval-comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
            </FormField>

            <div className="flex gap-2">
              <Button
                variant="success"
                className="flex-1"
                loading={act.isPending && !rejecting}
                onClick={() => {
                  setRejecting(false);
                  act.mutate({ decision: 'APPROVE', comment: comment || undefined });
                }}
              >
                <Gavel className="size-4" />
                Approve
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                loading={act.isPending && rejecting}
                onClick={() => {
                  // Two clicks to reject: the first asks for a reason, the
                  // second commits. Rejection closes the file, and a misclick
                  // that ends someone's application should not be one click
                  // away from approving it.
                  if (!rejecting) {
                    setRejecting(true);
                    return;
                  }
                  if (!comment.trim()) return;
                  act.mutate({ decision: 'REJECT', comment });
                }}
              >
                {rejecting ? 'Confirm rejection' : 'Reject'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {showAccept ? (
        <Button
          loading={acceptOffer.isPending}
          loadingText="Issuing contract"
          onClick={() => acceptOffer.mutate()}
        >
          <HandCoins className="size-4" />
          Accept offer and issue contract
        </Button>
      ) : null}

      {showSign ? (
        <Card>
          <CardContent className="flex flex-col gap-3 py-4">
            <p className="text-sm text-muted-foreground">
              Contract {application.contract?.contractNumber} is awaiting signature.
            </p>
            <FormField
              label="Signatory name"
              htmlFor="signatory"
              required
              description="As given by the borrower. Recorded with the signature."
            >
              <Input
                id="signatory"
                value={signatory}
                onChange={(event) => setSignatory(event.target.value)}
              />
            </FormField>
            <Button
              loading={signContract.isPending}
              loadingText="Booking loan"
              disabled={signatory.trim().length < 2}
              onClick={() =>
                signContract.mutate(
                  { signatoryName: signatory.trim() },
                  { onSuccess: (loan) => router.push(`/loans/${loan.id}`) },
                )
              }
            >
              <FileSignature className="size-4" />
              Record signature and book loan
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
