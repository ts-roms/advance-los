'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { usePortalLoan } from '@los/api-client';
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

export default function LoanDetailPage() {
  const params = useParams<{ id: string }>();
  const loan = usePortalLoan(params?.id ?? null);

  if (loan.isPending) return <Skeleton className="h-64 w-full" />;

  if (loan.isError) {
    return (
      <Alert intent="danger" title="Could not load this loan">
        {loan.error.message}
      </Alert>
    );
  }

  const account = loan.data;
  const currency = account.currency as CurrencyCode;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/loans"
          className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          <ArrowLeft className="size-4" />
          Your loans
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">{account.loanNumber}</h1>
      </div>

      {account.daysPastDue > 0 ? (
        <Alert intent="warning" title={`You are ${account.daysPastDue} days behind`}>
          Please get in touch so we can help you bring the account up to date.
        </Alert>
      ) : null}

      <Card>
        <CardContent className="grid grid-cols-2 gap-4 py-6 sm:grid-cols-4">
          <FieldValue label="Outstanding">
            <MoneyDisplay value={{ amount: account.outstanding, currency }} size="lg" />
          </FieldValue>
          <FieldValue label="Monthly payment">
            <MoneyDisplay value={{ amount: account.instalment, currency }} />
          </FieldValue>
          {account.nextDue ? (
            <FieldValue label="Next payment due">{formatDate(account.nextDue.dueDate)}</FieldValue>
          ) : (
            <FieldValue label="Status">Fully repaid</FieldValue>
          )}
          <FieldValue label="Paid so far">
            <MoneyDisplay value={{ amount: account.totalPaid ?? '0', currency }} />
          </FieldValue>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Payment schedule
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead numeric>#</TableHead>
                <TableHead>Due</TableHead>
                <TableHead numeric>Amount</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(account.schedule ?? []).map((row) => (
                <TableRow key={row.periodNumber}>
                  <TableCell numeric className="text-muted-foreground">
                    {row.periodNumber}
                  </TableCell>
                  <TableCell>{formatDate(row.dueDate)}</TableCell>
                  <TableCell numeric>
                    <MoneyDisplay value={{ amount: row.instalment, currency }} display="none" />
                  </TableCell>
                  <TableCell>
                    {row.isSettled ? (
                      <Badge intent="success" size="sm">
                        paid
                      </Badge>
                    ) : (
                      <Badge intent="neutral" size="sm">
                        due
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {account.payments && account.payments.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Your payments
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Receipt</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>How</TableHead>
                  <TableHead numeric>Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.payments.map((payment) => (
                  <TableRow key={payment.receiptNumber}>
                    <TableCell className="font-medium">{payment.receiptNumber}</TableCell>
                    <TableCell>{formatDate(payment.receivedAt)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {payment.method.toLowerCase().replace(/_/g, ' ')}
                    </TableCell>
                    <TableCell numeric>
                      <MoneyDisplay value={{ amount: payment.amount, currency }} display="none" />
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
  return new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
}
