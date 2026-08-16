'use client';

import Link from 'next/link';
import { usePortalLoans } from '@los/api-client';
import { Alert, Card, CardContent, EmptyState, MoneyDisplay, Skeleton } from '@los/ui';
import type { CurrencyCode } from '@los/shared';
import { Banknote } from 'lucide-react';

export default function LoansPage() {
  const loans = usePortalLoans();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Your loans</h1>
        <p className="mt-1 text-sm text-muted-foreground">What you owe and what you have paid.</p>
      </div>

      {loans.isError ? (
        <Alert intent="danger" title="Could not load your loans">
          {loans.error.message}
        </Alert>
      ) : null}

      {loans.isPending ? <Skeleton className="h-32 w-full" /> : null}

      {loans.data?.items.length === 0 ? (
        <EmptyState
          icon={Banknote}
          title="No loans yet"
          description="Once an approved application is signed and funded, your loan appears here."
        />
      ) : null}

      <div className="flex flex-col gap-3">
        {loans.data?.items.map((loan) => (
          <Card key={loan.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div>
                <Link
                  href={`/loans/${loan.id}`}
                  className="font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {loan.loanNumber}
                </Link>
                <p className="mt-1 text-sm text-muted-foreground">
                  {loan.status === 'CLOSED' ? 'Fully repaid' : `Monthly payment `}
                  {loan.status === 'CLOSED' ? null : (
                    <MoneyDisplay
                      value={{ amount: loan.instalment, currency: loan.currency as CurrencyCode }}
                    />
                  )}
                </p>
                {/* Stated plainly rather than as a status chip. A borrower in
                    arrears needs to know, and "DPD 122" is not something to
                    make them decode. */}
                {loan.daysPastDue > 0 ? (
                  <p className="mt-1 text-sm font-medium text-danger">
                    {loan.daysPastDue} days behind
                  </p>
                ) : null}
              </div>

              <div className="text-right">
                <MoneyDisplay
                  value={{ amount: loan.outstanding, currency: loan.currency as CurrencyCode }}
                  size="lg"
                />
                <p className="text-xs text-muted-foreground">Outstanding</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
