'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  useApplication,
  usePendingApproval,
  useRecordedCredit,
  useSession,
} from '@los/api-client';
import {
  Alert,
  ApplicationStatusBadge,
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldValue,
  KycStatusBadge,
  MoneyDisplay,
  PercentageDisplay,
  Separator,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Timeline,
} from '@los/ui';
import type { CurrencyCode, KycStatus } from '@los/shared';
import { ArrowLeft, Check, X } from 'lucide-react';
import { ActionBar } from './action-bar';
import { AdvisoryPanel } from './advisory-panel';

export default function ApplicationDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? null;

  const session = useSession();
  const application = useApplication(id);

  const permissions = session.data?.permissions ?? [];
  // Fetched only when the role may see them. Firing them regardless would fill
  // an analyst's console with 403s and make a real permission problem harder to
  // spot.
  const credit = useRecordedCredit(id, { enabled: permissions.includes('credit.read') });
  const approval = usePendingApproval(id, { enabled: permissions.includes('approval.read') });

  if (application.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-72" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (application.isError) {
    return (
      <Alert intent="danger" title="Could not load this application">
        {application.error.message}
      </Alert>
    );
  }

  const app = application.data;
  const currency = app.currency as CurrencyCode;
  const latestDecision = credit.data?.decisions[0] ?? null;
  const latestAssessment = credit.data?.assessments[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/queue"
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-4" />
            Work queue
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight">{app.applicationNumber}</h1>
            <ApplicationStatusBadge status={app.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {app.product.name} · {app.applicant?.fullName ?? 'No applicant on file'}
          </p>
        </div>

        <ActionBar application={app} permissions={permissions} pending={approval.data?.pending ?? null} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle as="h2" className="text-base">
                Requested
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <FieldValue label="Amount">
                <MoneyDisplay value={{ amount: app.requestedAmount, currency }} display="code" />
              </FieldValue>
              <FieldValue label="Term">{app.requestedTermMonths} months</FieldValue>
              <FieldValue label="Purpose">{app.purpose ?? '—'}</FieldValue>
              <FieldValue label="Assigned">{app.assignedToName ?? 'Unassigned'}</FieldValue>

              {app.approvedAmount ? (
                <>
                  <FieldValue label="Approved amount">
                    <MoneyDisplay value={{ amount: app.approvedAmount, currency }} display="code" />
                  </FieldValue>
                  <FieldValue label="Approved term">{app.approvedTermMonths} months</FieldValue>
                  <FieldValue
                    label="Offer expires"
                    hint={
                      app.offerExpiresAt && new Date(app.offerExpiresAt) < new Date()
                        ? 'This offer has lapsed.'
                        : undefined
                    }
                  >
                    {app.offerExpiresAt ? formatDate(app.offerExpiresAt) : '—'}
                  </FieldValue>
                </>
              ) : null}
            </CardContent>
          </Card>

          {credit.isError ? (
            <Alert intent="warning" title="Credit detail unavailable">
              {credit.error.message}
            </Alert>
          ) : null}

          {latestDecision ? (
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-3">
                <CardTitle as="h2" className="text-base">
                  Decision
                </CardTitle>
                <Badge intent={decisionIntent(latestDecision.outcome)}>
                  {latestDecision.outcome.toLowerCase().replace(/_/g, ' ')}
                </Badge>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <FieldValue label="Source">{latestDecision.source}</FieldValue>
                  <FieldValue label="Engine">{latestDecision.engineVersion}</FieldValue>
                  <FieldValue label="Decided">{formatDateTime(latestDecision.decidedAt)}</FieldValue>
                  <FieldValue label="By">
                    {latestDecision.decidedBySystem ?? latestDecision.decidedByStaffId ?? '—'}
                  </FieldValue>
                </div>

                {latestDecision.reasonText ? (
                  <p className="text-sm">{latestDecision.reasonText}</p>
                ) : null}

                {latestDecision.rules.length > 0 ? (
                  <div>
                    <Separator className="mb-3" />
                    <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Rules evaluated
                    </h3>
                    {/* The full trace, passes included. Showing only failures
                        would leave a reader unable to tell "this rule passed"
                        from "this rule never ran" — and which rules ran is the
                        part that makes a decision reproducible. */}
                    <ul className="flex flex-col gap-1.5">
                      {latestDecision.rules.map((rule) => (
                        <li key={rule.code} className="flex items-start gap-2 text-sm">
                          {rule.passed ? (
                            <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Passed" />
                          ) : (
                            <X className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Failed" />
                          )}
                          <span className={rule.passed ? 'text-muted-foreground' : ''}>
                            <span className="font-mono text-xs">{rule.code}</span>
                            {rule.failureMessage ? ` — ${rule.failureMessage}` : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* Beside the decision, never inside it. The rules above decided this
              file; this says what the model thought while they did. */}
          {latestAssessment ? <AdvisoryPanel assessment={latestAssessment} /> : null}

          {latestAssessment ? (
            <Card>
              <CardHeader>
                <CardTitle as="h2" className="text-base">
                  Affordability
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Measure</TableHead>
                      <TableHead numeric>Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(
                      [
                        ['Gross monthly income', latestAssessment.grossMonthlyIncome],
                        ['Recognised income', latestAssessment.recognisedMonthlyIncome],
                        ['Net monthly income', latestAssessment.netMonthlyIncome],
                        ['Existing obligations', latestAssessment.existingMonthlyObligations],
                        ['Proposed instalment', latestAssessment.proposedInstalment],
                        ['Disposable income', latestAssessment.disposableIncome],
                      ] as const
                    ).map(([label, amount]) => (
                      <TableRow key={label}>
                        <TableCell>{label}</TableCell>
                        <TableCell numeric>
                          <MoneyDisplay
                            value={{ amount, currency: latestAssessment.currency as CurrencyCode }}
                            display="none"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow>
                      <TableCell className="font-medium">Debt-to-income</TableCell>
                      <TableCell numeric className="font-medium">
                        <PercentageDisplay value={latestAssessment.debtToIncomeRatio} />
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          {app.applicant ? (
            <Card>
              <CardHeader>
                <CardTitle as="h2" className="text-base">
                  Applicant
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <FieldValue label="Name">{app.applicant.fullName}</FieldValue>
                <FieldValue label="Customer number">{app.applicant.customerNumber}</FieldValue>
                <FieldValue label="Email">{app.applicant.email}</FieldValue>
                <FieldValue label="Mobile">{app.applicant.mobileNumber}</FieldValue>
                <FieldValue label="KYC">
                  <KycStatusBadge status={app.applicant.kycStatus as KycStatus} />
                </FieldValue>
              </CardContent>
            </Card>
          ) : null}

          {approval.data?.pending ? (
            <Card>
              <CardHeader>
                <CardTitle as="h2" className="text-base">
                  Awaiting approval
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <FieldValue label="Step">{approval.data.pending.stepNumber}</FieldValue>
                <FieldValue label="Required role">{approval.data.pending.requiredRoleCode}</FieldValue>
                <FieldValue label="Approvals">
                  {approval.data.pending.receivedApprovals} of{' '}
                  {approval.data.pending.requiredApprovals}
                </FieldValue>
                <FieldValue label="Authority for">
                  <MoneyDisplay
                    value={{
                      amount: approval.data.pending.amount,
                      currency: approval.data.pending.currency as CurrencyCode,
                    }}
                    display="code"
                  />
                </FieldValue>
              </CardContent>
            </Card>
          ) : null}

          {app.loanAccount ? (
            <Card>
              <CardHeader>
                <CardTitle as="h2" className="text-base">
                  Booked loan
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <FieldValue label="Loan number">
                  <Link
                    href={`/loans/${app.loanAccount.id}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {app.loanAccount.loanNumber}
                  </Link>
                </FieldValue>
                <FieldValue label="Status">
                  {app.loanAccount.status.toLowerCase().replace(/_/g, ' ')}
                </FieldValue>
              </CardContent>
            </Card>
          ) : null}

          {app.history && app.history.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle as="h2" className="text-base">
                  History
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Timeline
                  // Newest first, which is what Timeline documents and what a
                  // reader checking "what just happened" wants at the top.
                  entries={[...app.history].reverse().map((entry, index) => ({
                    id: `${entry.toStatus}-${index}`,
                    title: entry.toStatus.toLowerCase().replace(/_/g, ' '),
                    description: entry.reason ?? undefined,
                    timestamp: entry.at,
                    actor: entry.actorName ?? 'System',
                  }))}
                />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function decisionIntent(outcome: string) {
  switch (outcome) {
    case 'APPROVE':
      return 'success' as const;
    case 'CONDITIONAL_APPROVAL':
      return 'info' as const;
    case 'REFER':
      return 'pending' as const;
    case 'DECLINE':
      return 'danger' as const;
    default:
      return 'neutral' as const;
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-PH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
