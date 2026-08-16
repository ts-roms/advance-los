'use client';

import Link from 'next/link';
import { usePortalApplications } from '@los/api-client';
import {
  Alert,
  ApplicationStatusBadge,
  Button,
  Card,
  CardContent,
  EmptyState,
  MoneyDisplay,
  Skeleton,
} from '@los/ui';
import type { CurrencyCode } from '@los/shared';
import { FileText } from 'lucide-react';

export default function ApplicationsPage() {
  const applications = usePortalApplications();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Your applications</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Everything you have applied for, and where it has got to.
        </p>
      </div>

      {applications.isError ? (
        <Alert intent="danger" title="Could not load your applications">
          {applications.error.message}
        </Alert>
      ) : null}

      {applications.isPending ? <Skeleton className="h-32 w-full" /> : null}

      {applications.data?.items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No applications yet"
          description="Start one and it will appear here so you can follow its progress."
          action={
            <Button asChild size="touch">
              <Link href="/">Browse loans</Link>
            </Button>
          }
        />
      ) : null}

      {/* Cards rather than a table. This is a phone-first surface, and a
          borrower reads one application at a time — the staff queue is the
          screen that needs to scan fifty. */}
      <div className="flex flex-col gap-3">
        {applications.data?.items.map((application) => (
          <Card key={application.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="min-w-48">
                <div className="flex items-center gap-2">
                  <Link
                    href={`/applications/${application.id}`}
                    className="font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {application.productName}
                  </Link>
                  <ApplicationStatusBadge status={application.status} />
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {application.applicationNumber} · {application.requestedTermMonths} months
                </p>
              </div>

              <div className="text-right">
                <MoneyDisplay
                  value={{
                    amount: application.approvedAmount ?? application.requestedAmount,
                    currency: application.currency as CurrencyCode,
                  }}
                  size="lg"
                />
                <p className="text-xs text-muted-foreground">
                  {application.approvedAmount ? 'Approved' : 'Requested'}
                </p>
              </div>

              {application.canAcceptOffer ? (
                <Button asChild size="touch">
                  <Link href={`/applications/${application.id}`}>Review your offer</Link>
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
