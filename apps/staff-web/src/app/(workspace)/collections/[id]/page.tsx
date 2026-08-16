'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  useCollectionCase,
  useLogCollectionActivity,
  useSession,
  useWaivePenalty,
} from '@los/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldValue,
  FormField,
  Input,
  MoneyDisplay,
  Select,
  Skeleton,
  Timeline,
} from '@los/ui';
import type { CurrencyCode } from '@los/shared';
import { ArrowLeft, HandCoins, Save } from 'lucide-react';

const ACTIVITY_TYPES = [
  { value: 'CALL', label: 'Call' },
  { value: 'SMS', label: 'SMS' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'FIELD_VISIT', label: 'Field visit' },
  { value: 'LETTER', label: 'Letter' },
  { value: 'PROMISE_TO_PAY', label: 'Promise to pay' },
  { value: 'PROMISE_BROKEN', label: 'Promise broken' },
  { value: 'NOTE', label: 'Note' },
  { value: 'ESCALATION', label: 'Escalate' },
];

const OUTCOMES = [
  { value: 'REACHED', label: 'Reached the borrower' },
  { value: 'NO_ANSWER', label: 'No answer' },
  { value: 'WRONG_NUMBER', label: 'Wrong number' },
  { value: 'THIRD_PARTY', label: 'Spoke to someone else' },
  { value: 'REFUSED_TO_PAY', label: 'Refused to pay' },
  { value: 'DISPUTED', label: 'Disputes the debt' },
  { value: 'NOT_APPLICABLE', label: 'Not applicable' },
];

export default function CollectionCasePage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? null;

  const session = useSession();
  const detail = useCollectionCase(id);
  const permissions = session.data?.permissions ?? [];

  if (detail.isPending) return <Skeleton className="h-64 w-full" />;

  if (detail.isError) {
    return (
      <Alert intent="danger" title="Could not load this case">
        {detail.error.message}
      </Alert>
    );
  }

  const data = detail.data;
  const currency = data.currency as CurrencyCode;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/collections"
          className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          <ArrowLeft className="size-4" />
          Collections
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight">{data.caseNumber}</h1>
          <Badge intent={data.status === 'PROMISED' ? 'pending' : data.status === 'CURED' ? 'success' : 'danger'}>
            {data.status.toLowerCase().replace(/_/g, ' ')}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.borrowerName} ·{' '}
          <Link href={`/loans/${data.loanId}`} className="underline-offset-4 hover:underline">
            {data.loanNumber}
          </Link>
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          {permissions.includes('collection.act') && !data.closedAt ? (
            <ActivityForm caseId={data.id} />
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle as="h2" className="text-base">
                History
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.activities.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nothing recorded yet. Every call, message and visit belongs here — it is the
                  record read in a dispute.
                </p>
              ) : (
                <Timeline
                  entries={data.activities.map((activity) => ({
                    id: activity.id,
                    title: activity.type.toLowerCase().replace(/_/g, ' '),
                    description:
                      activity.note ??
                      (activity.promisedAmount
                        ? `Promised ${activity.promisedAmount} by ${activity.promisedDate}`
                        : undefined),
                    timestamp: activity.occurredAt,
                    actor: activity.outcome === 'NOT_APPLICABLE' ? undefined : activity.outcome.toLowerCase().replace(/_/g, ' '),
                    intent:
                      activity.type === 'PROMISE_TO_PAY'
                        ? ('pending' as const)
                        : activity.type === 'PROMISE_BROKEN'
                          ? ('danger' as const)
                          : ('neutral' as const),
                  }))}
                />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle as="h2" className="text-base">
                The account
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <FieldValue label="Days past due">
                <span className={data.daysPastDue > 90 ? 'font-medium text-danger' : 'font-medium'}>
                  {data.daysPastDue}
                </span>
              </FieldValue>
              <FieldValue label="Overdue when opened">
                <MoneyDisplay value={{ amount: data.amountOverdueAtOpen, currency }} display="code" />
              </FieldValue>
              <FieldValue label="Penalties outstanding">
                <MoneyDisplay value={{ amount: data.penaltyBalance, currency }} display="code" />
              </FieldValue>
              <FieldValue label="Mobile">{data.mobileNumber}</FieldValue>
              <FieldValue label="Email">{data.email}</FieldValue>
              {data.promisedDate ? (
                <FieldValue label="Promised">
                  <MoneyDisplay
                    value={{ amount: data.promisedAmount ?? '0', currency }}
                    display="none"
                  />{' '}
                  by {data.promisedDate}
                </FieldValue>
              ) : null}
            </CardContent>
          </Card>

          {permissions.includes('penalty.waive') && Number(data.penaltyBalance) > 0 ? (
            <WaiveForm caseId={data.id} penaltyBalance={data.penaltyBalance} currency={currency} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ActivityForm({ caseId }: { caseId: string }) {
  const log = useLogCollectionActivity(caseId);

  const [type, setType] = React.useState('CALL');
  const [outcome, setOutcome] = React.useState('REACHED');
  const [note, setNote] = React.useState('');
  const [promisedAmount, setPromisedAmount] = React.useState('');
  const [promisedDate, setPromisedDate] = React.useState('');

  const isPromise = type === 'PROMISE_TO_PAY';
  const ready = !isPromise || (/^\d{1,15}(\.\d{1,4})?$/.test(promisedAmount) && promisedDate !== '');

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="text-base">
          Record what happened
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {log.isError ? (
          <Alert intent="danger" title="Not recorded">
            {log.error.message}
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="What" htmlFor="activity-type">
            <Select
              id="activity-type"
              options={ACTIVITY_TYPES}
              value={type}
              onChange={(event) => setType(event.target.value)}
            />
          </FormField>
          <FormField label="Outcome" htmlFor="activity-outcome">
            <Select
              id="activity-outcome"
              options={OUTCOMES}
              value={outcome}
              onChange={(event) => setOutcome(event.target.value)}
            />
          </FormField>
        </div>

        {isPromise ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Amount promised" htmlFor="promised-amount" required>
              <Input
                id="promised-amount"
                inputMode="decimal"
                value={promisedAmount}
                onChange={(event) => setPromisedAmount(event.target.value)}
              />
            </FormField>
            <FormField
              label="By when"
              htmlFor="promised-date"
              required
              description="A date in the past is refused — it would be reported as broken immediately."
            >
              <Input
                id="promised-date"
                type="date"
                value={promisedDate}
                onChange={(event) => setPromisedDate(event.target.value)}
              />
            </FormField>
          </div>
        ) : null}

        <FormField
          label="Note"
          htmlFor="activity-note"
          description="In your own words. This is read in disputes and cannot be edited afterwards."
        >
          <Input
            id="activity-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>

        <div>
          <Button
            loading={log.isPending}
            disabled={!ready}
            onClick={() =>
              log.mutate(
                {
                  type,
                  outcome,
                  note: note.trim() || undefined,
                  promisedAmount: isPromise ? promisedAmount : undefined,
                  promisedDate: isPromise ? promisedDate : undefined,
                },
                {
                  onSuccess: () => {
                    setNote('');
                    setPromisedAmount('');
                    setPromisedDate('');
                  },
                },
              )
            }
          >
            <Save className="size-4" />
            Record
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function WaiveForm({
  caseId,
  penaltyBalance,
  currency,
}: {
  caseId: string;
  penaltyBalance: string;
  currency: CurrencyCode;
}) {
  const waive = useWaivePenalty(caseId);
  const [amount, setAmount] = React.useState('');
  const [reason, setReason] = React.useState('');

  const ready =
    /^\d{1,15}(\.\d{1,4})?$/.test(amount) &&
    Number(amount) > 0 &&
    Number(amount) <= Number(penaltyBalance) &&
    reason.trim().length >= 8;

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="text-base">
          Waive penalties
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {waive.isError ? (
          <Alert intent="danger" title="Not waived">
            {waive.error.message}
          </Alert>
        ) : null}

        <p className="text-sm text-muted-foreground">
          {/* Named as a concession rather than a correction, because that is
              what the ledger will record. */}
          Forgiving a charge that was correctly raised. Up to{' '}
          <MoneyDisplay value={{ amount: penaltyBalance, currency }} display="none" /> available.
        </p>

        <FormField label="Amount" htmlFor="waive-amount" required>
          <Input
            id="waive-amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </FormField>

        <FormField
          label="Reason"
          htmlFor="waive-reason"
          required
          description="The institution has to be able to justify this later."
        >
          <Input
            id="waive-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </FormField>

        <Button
          variant="destructive"
          loading={waive.isPending}
          disabled={!ready}
          onClick={() =>
            waive.mutate(
              { amount, reason: reason.trim() },
              {
                onSuccess: () => {
                  setAmount('');
                  setReason('');
                },
              },
            )
          }
        >
          <HandCoins className="size-4" />
          Waive
        </Button>
      </CardContent>
    </Card>
  );
}
