'use client';

import * as React from 'react';
import { useReversePayment, type PaymentResponse } from '@los/api-client';
import { Badge, Button, Input, MoneyDisplay, TableCell, TableRow } from '@los/ui';
import type { CurrencyCode } from '@los/shared';
import { Undo2 } from 'lucide-react';

interface ReceiptRowProps {
  payment: PaymentResponse;
  loanId: string;
  currency: CurrencyCode;
  canReverse: boolean;
}

/**
 * One receipt, with the option to reverse it.
 *
 * Reversal asks for a reason inline rather than behind a dialog, and takes two
 * clicks: the first opens the field, the second commits. Taking money back off
 * a borrower's account should not be a single click in a table row, next to
 * nothing else that is destructive.
 */
export function ReceiptRow({ payment, loanId, currency, canReverse }: ReceiptRowProps) {
  const reverse = useReversePayment(loanId);
  const [reason, setReason] = React.useState('');
  const [confirming, setConfirming] = React.useState(false);

  const isReversed = payment.status === 'REVERSED';

  return (
    <>
      <TableRow className={isReversed ? 'text-muted-foreground line-through' : ''}>
        <TableCell className="font-medium">{payment.receiptNumber}</TableCell>
        <TableCell className="text-muted-foreground">{payment.receivedAt}</TableCell>
        <TableCell className="text-muted-foreground">
          {payment.method.toLowerCase().replace(/_/g, ' ')}
        </TableCell>
        <TableCell numeric>
          <MoneyDisplay value={{ amount: payment.amount, currency }} display="none" />
        </TableCell>
        <TableCell numeric>
          <MoneyDisplay value={{ amount: payment.appliedAmount, currency }} display="none" />
        </TableCell>
        <TableCell numeric className={payment.unappliedAmount !== '0' ? 'font-medium' : ''}>
          <MoneyDisplay value={{ amount: payment.unappliedAmount, currency }} display="none" />
        </TableCell>
        <TableCell className="text-muted-foreground">{payment.externalReference ?? '—'}</TableCell>
        <TableCell>
          {isReversed ? (
            <Badge intent="danger" size="sm">
              reversed
            </Badge>
          ) : canReverse ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirming((open) => !open)}>
              <Undo2 className="size-4" />
              Reverse
            </Button>
          ) : (
            <Badge intent="success" size="sm">
              posted
            </Badge>
          )}
        </TableCell>
      </TableRow>

      {confirming && !isReversed ? (
        <TableRow>
          <TableCell colSpan={8} className="bg-muted/40">
            <div className="flex flex-wrap items-center gap-3 py-1">
              <label htmlFor={`reason-${payment.id}`} className="text-sm">
                Reason for reversing {payment.receiptNumber}
              </label>
              <Input
                id={`reason-${payment.id}`}
                className="max-w-md flex-1"
                placeholder="Cheque returned unpaid, receipt applied to the wrong loan…"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <Button
                variant="destructive"
                size="sm"
                loading={reverse.isPending}
                disabled={reason.trim().length < 4}
                onClick={() =>
                  reverse.mutate(
                    { paymentId: payment.id, reason: reason.trim() },
                    { onSuccess: () => setConfirming(false) },
                  )
                }
              >
                Confirm reversal
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              {reverse.isError ? (
                <p className="w-full text-sm text-danger">{reverse.error.message}</p>
              ) : null}
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
