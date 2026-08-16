'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { usePortalAcceptOffer, usePortalApplication } from '@los/api-client';
import {
  Alert,
  ApplicationStatusBadge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldValue,
  MoneyDisplay,
  Skeleton,
  Timeline,
} from '@los/ui';
import type { CurrencyCode } from '@los/shared';
import { ArrowLeft, Check } from 'lucide-react';

/** Plain English for a borrower. The raw status is an internal vocabulary. */
const STATUS_EXPLANATION: Record<string, string> = {
  DRAFT: 'You have not submitted this yet.',
  SUBMITTED: 'We have received it and will be in touch.',
  UNDER_REVIEW: 'We are checking the details you gave us.',
  PENDING_DOCUMENTS: 'We need a document from you before we can continue.',
  KYC_REVIEW: 'We are verifying your identity.',
  DOCUMENT_REVIEW: 'We are checking your documents.',
  CREDIT_ASSESSMENT: 'We are assessing affordability.',
  PENDING_APPROVAL: 'Waiting for a decision.',
  MANUAL_REVIEW: 'A member of our team is reviewing this personally.',
  APPROVED: 'Approved. Review your offer below.',
  OFFER_ACCEPTED: 'You have accepted. We are preparing your agreement.',
  CONTRACT_SIGNED: 'Signed. Your funds are being released.',
  DISBURSED: 'Your loan has been funded.',
  REJECTED: 'We were not able to approve this application.',
  CANCELLED: 'This application was cancelled.',
  EXPIRED: 'This offer expired before it was accepted.',
};

export default function ApplicationDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id ?? null;

  const application = usePortalApplication(id);
  const acceptOffer = usePortalAcceptOffer(id ?? '');

  if (application.isPending) return <Skeleton className="h-64 w-full" />;

  if (application.isError) {
    return (
      <Alert intent="danger" title="Could not load this application">
        {application.error.message}
      </Alert>
    );
  }

  const app = application.data;
  const currency = app.currency as CurrencyCode;
  const expired = app.offerExpiresAt ? new Date(app.offerExpiresAt) < new Date() : false;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/applications"
          className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          <ArrowLeft className="size-4" />
          Applications
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight">{app.productName}</h1>
          <ApplicationStatusBadge status={app.status} />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {STATUS_EXPLANATION[app.status] ?? app.applicationNumber}
        </p>
      </div>

      {app.canAcceptOffer && !expired ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Your offer
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4">
              <FieldValue label="Amount">
                <MoneyDisplay
                  value={{ amount: app.approvedAmount ?? app.requestedAmount, currency }}
                  size="lg"
                />
              </FieldValue>
              <FieldValue label="Over">
                {app.approvedTermMonths ?? app.requestedTermMonths} months
              </FieldValue>
            </div>

            {app.offerExpiresAt ? (
              <p className="text-sm text-muted-foreground">
                This offer is open until {formatDate(app.offerExpiresAt)}.
              </p>
            ) : null}

            {acceptOffer.isError ? (
              <Alert intent="danger" title="Could not accept the offer">
                {acceptOffer.error.message}
              </Alert>
            ) : null}

            <Button
              size="touch"
              loading={acceptOffer.isPending}
              loadingText="Accepting your offer"
              onClick={() => acceptOffer.mutate(undefined, { onSuccess: () => router.refresh() })}
            >
              <Check className="size-4" />
              Accept this offer
            </Button>
            <p className="text-xs text-muted-foreground">
              Accepting produces your agreement. You will be asked to sign it before any money
              is released.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {expired && app.status === 'APPROVED' ? (
        <Alert intent="warning" title="This offer has expired">
          Please contact us if you would still like to go ahead.
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            What you applied for
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <FieldValue label="Reference">{app.applicationNumber}</FieldValue>
          <FieldValue label="Amount requested">
            <MoneyDisplay value={{ amount: app.requestedAmount, currency }} />
          </FieldValue>
          <FieldValue label="Term">{app.requestedTermMonths} months</FieldValue>
          {app.purpose ? <FieldValue label="Purpose">{app.purpose}</FieldValue> : null}
          {app.contract ? (
            <>
              <FieldValue label="Monthly payment">
                <MoneyDisplay value={{ amount: app.contract.instalment, currency }} />
              </FieldValue>
              <FieldValue label="Total to repay">
                <MoneyDisplay value={{ amount: app.contract.totalRepayable, currency }} />
              </FieldValue>
            </>
          ) : null}
        </CardContent>
      </Card>

      {app.loanId ? (
        <Alert intent="success" title="Your loan is open">
          <Link href={`/loans/${app.loanId}`} className="underline underline-offset-4">
            View your loan and payment schedule
          </Link>
        </Alert>
      ) : null}

      {app.timeline && app.timeline.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Progress
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Timeline
              entries={[...app.timeline].reverse().map((entry, index) => ({
                id: `${entry.status}-${index}`,
                title: STATUS_EXPLANATION[entry.status] ?? entry.status.toLowerCase().replace(/_/g, ' '),
                timestamp: entry.at,
              }))}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'long', year: 'numeric' });
}
