'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useLoanAccount, useLoanPayments, useSession } from '@los/api-client';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldValue,
  MoneyDisplay,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@los/ui';
import type { CurrencyCode } from '@los/shared';
import { ArrowLeft } from 'lucide-react';
import { ServicingActions } from './servicing-actions';

export default function LoanDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? null;

  const session = useSession();
  const loan = useLoanAccount(id);
  const permissions = session.data?.permissions ?? [];
  const payments = useLoanPayments(permissions.includes('payment.read') ? id : null);

  if (loan.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (loan.isError) {
    return (
      <Alert intent="danger" title="Could not load this loan">
        {loan.error.message}
      </Alert>
    );
  }

  const account = loan.data;
  const currency = account.currency as CurrencyCode;

  // Derived from the ledger the API returned, not from the cached columns:
  // the ledger is the authority (ADR-0008), and a screen that reads the cache
  // would show a stale figure without anything indicating it is stale.
  const outstanding = account.ledger.at(-1)?.balanceAfter ?? '0';
  const settledPeriods = account.schedule.filter((row) => row.isSettled).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/loans"
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-4" />
            Loans
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight">{account.loanNumber}</h1>
            <Badge intent={account.status === 'ACTIVE' ? 'success' : 'neutral'}>
              {account.status.toLowerCase().replace(/_/g, ' ')}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {settledPeriods} of {account.schedule.length} periods settled
          </p>
        </div>

        <ServicingActions account={account} permissions={permissions} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Position
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <FieldValue label="Principal">
            <MoneyDisplay value={{ amount: account.principal, currency }} display="code" />
          </FieldValue>
          <FieldValue label="Outstanding" hint="Derived from the ledger.">
            <MoneyDisplay value={{ amount: outstanding, currency }} display="code" />
          </FieldValue>
          <FieldValue label="Instalment">
            <MoneyDisplay value={{ amount: account.instalment, currency }} display="code" />
          </FieldValue>
          <FieldValue label="First due">{account.firstDueDate ?? '—'}</FieldValue>
          <FieldValue label="Maturity">{account.maturityDate ?? '—'}</FieldValue>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Ledger
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {account.ledger.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              Nothing posted yet. The ledger opens when the loan is disbursed.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead numeric>#</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Entry</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead numeric>Debit</TableHead>
                  <TableHead numeric>Credit</TableHead>
                  <TableHead numeric>Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.ledger.map((entry) => (
                  <TableRow key={entry.sequenceNumber}>
                    <TableCell numeric className="text-muted-foreground">
                      {entry.sequenceNumber}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{entry.effectiveDate}</TableCell>
                    <TableCell className="font-mono text-xs">{entry.type}</TableCell>
                    <TableCell className="text-muted-foreground">{entry.description ?? '—'}</TableCell>
                    {/* Debits and credits in their own columns, the way a
                        statement is read. One signed column forces the reader
                        to decode the convention on every row. */}
                    <TableCell numeric>
                      {entry.direction === 'DEBIT' ? (
                        <MoneyDisplay value={{ amount: entry.amount, currency }} display="none" />
                      ) : null}
                    </TableCell>
                    <TableCell numeric>
                      {entry.direction === 'CREDIT' ? (
                        <MoneyDisplay value={{ amount: entry.amount, currency }} display="none" />
                      ) : null}
                    </TableCell>
                    <TableCell numeric className="font-medium">
                      <MoneyDisplay value={{ amount: entry.balanceAfter, currency }} display="none" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Amortisation schedule
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead numeric>Period</TableHead>
                <TableHead>Due</TableHead>
                <TableHead numeric>Instalment</TableHead>
                <TableHead numeric>Principal</TableHead>
                <TableHead numeric>Interest</TableHead>
                <TableHead numeric>Closing</TableHead>
                <TableHead>State</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {account.schedule.map((row) => (
                <TableRow key={row.periodNumber} className={row.isSettled ? 'text-muted-foreground' : ''}>
                  <TableCell numeric>{row.periodNumber}</TableCell>
                  <TableCell>{row.dueDate}</TableCell>
                  <TableCell numeric>
                    <MoneyDisplay value={{ amount: row.instalment, currency }} display="none" />
                  </TableCell>
                  <TableCell numeric>
                    <MoneyDisplay value={{ amount: row.principal, currency }} display="none" />
                  </TableCell>
                  <TableCell numeric>
                    <MoneyDisplay value={{ amount: row.interest, currency }} display="none" />
                  </TableCell>
                  <TableCell numeric>
                    <MoneyDisplay value={{ amount: row.closingBalance, currency }} display="none" />
                  </TableCell>
                  <TableCell>
                    {row.isSettled ? (
                      <Badge intent="success" size="sm">
                        settled
                      </Badge>
                    ) : (
                      <Badge intent="neutral" size="sm">
                        open
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {payments.data && payments.data.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Receipts
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Receipt</TableHead>
                  <TableHead>Received</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead numeric>Amount</TableHead>
                  <TableHead numeric>Applied</TableHead>
                  <TableHead numeric>Unapplied</TableHead>
                  <TableHead>Reference</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.data.map((payment) => (
                  <TableRow key={payment.id}>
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
                      <MoneyDisplay
                        value={{ amount: payment.unappliedAmount, currency }}
                        display="none"
                      />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {payment.externalReference ?? '—'}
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
