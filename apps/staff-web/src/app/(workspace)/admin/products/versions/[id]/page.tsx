'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  usePublishVersion,
  useProductVersion,
  useSession,
  useSubmitVersion,
  useUpdateVersion,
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
  PercentageDisplay,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@los/ui';
import type { CurrencyCode } from '@los/shared';
import { ArrowLeft, Check, Send } from 'lucide-react';

export default function VersionDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? null;

  const session = useSession();
  const version = useProductVersion(id);
  const permissions = session.data?.permissions ?? [];

  if (version.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (version.isError) {
    return (
      <Alert intent="danger" title="Could not load this version">
        {version.error.message}
      </Alert>
    );
  }

  const data = version.data;
  const currency = data.currency as CurrencyCode;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/admin/products"
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-4" />
            Products
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight">
              {data.product.name} v{data.versionNumber}
            </h1>
            <Badge intent={data.status === 'ACTIVE' ? 'success' : data.status === 'PENDING_APPROVAL' ? 'pending' : 'neutral'}>
              {data.status.toLowerCase().replace(/_/g, ' ')}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.editable
              ? 'Draft — editable until it is submitted for approval.'
              : 'Frozen. Draft a new version to change these terms.'}
          </p>
        </div>

        <VersionActions version={data} permissions={permissions} />
      </div>

      {data.editable && permissions.includes('product.update') ? (
        <EditForm version={data} />
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Pricing and limits
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <FieldValue label="Base annual rate">
              <PercentageDisplay value={data.pricing.baseAnnualRate} />
            </FieldValue>
            <FieldValue label="Interest method">{data.pricing.interestMethod}</FieldValue>
            <FieldValue label="Minimum amount">
              <MoneyDisplay value={{ amount: data.amount.min, currency }} display="code" />
            </FieldValue>
            <FieldValue label="Maximum amount">
              <MoneyDisplay value={{ amount: data.amount.max, currency }} display="code" />
            </FieldValue>
            <FieldValue label="Term">
              {data.term.minMonths}–{data.term.maxMonths} months
            </FieldValue>
            <FieldValue label="Frequency">{data.pricing.repaymentFrequency}</FieldValue>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Eligibility thresholds
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <FieldValue label="Minimum age">{data.thresholds.minAge}</FieldValue>
            <FieldValue label="Max age at maturity">{data.thresholds.maxAgeAtMaturity}</FieldValue>
            <FieldValue label="Minimum income">
              <MoneyDisplay
                value={{ amount: data.thresholds.minMonthlyGrossIncome, currency }}
                display="code"
              />
            </FieldValue>
            <FieldValue label="Max debt-to-income">
              <PercentageDisplay value={data.thresholds.maxDebtToIncomeRatio} />
            </FieldValue>
            <FieldValue label="Min employment">
              {data.thresholds.minEmploymentMonths} months
            </FieldValue>
            <FieldValue label="Min credit score">
              {data.thresholds.minCreditScore ?? 'Not required'}
            </FieldValue>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Repayment and penalties
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <FieldValue label="First payment offset">
              {data.repayment.firstPaymentOffsetDays} days
            </FieldValue>
            <FieldValue label="Grace period">{data.repayment.gracePeriodDays} days</FieldValue>
            <FieldValue label="Late penalty rate">
              {data.repayment.latePenaltyRate ? (
                <PercentageDisplay value={data.repayment.latePenaltyRate} />
              ) : (
                'None'
              )}
            </FieldValue>
            <FieldValue label="Penalty grace">
              {data.repayment.latePenaltyGraceDays} days
            </FieldValue>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Structure
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <FieldValue label="Collateral">
              {data.structure.requiresCollateral ? 'Required' : 'Not required'}
            </FieldValue>
            <FieldValue label="Guarantor">
              {data.structure.requiresGuarantor ? 'Required' : 'Not required'}
            </FieldValue>
            <FieldValue label="Co-borrowers">
              {data.structure.allowsCoBorrower ? `Up to ${data.structure.maxCoBorrowers}` : 'Not allowed'}
            </FieldValue>
            <FieldValue label="Disburse to dealer">
              {data.structure.disburseToDealer ? 'Yes' : 'No'}
            </FieldValue>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Eligibility rules
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead numeric>Priority</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Effect</TableHead>
                <TableHead>Message when it fails</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.eligibilityRules.map((rule) => (
                <TableRow key={rule.code}>
                  <TableCell numeric className="text-muted-foreground">{rule.priority}</TableCell>
                  <TableCell className="font-mono text-xs">{rule.code}</TableCell>
                  <TableCell>{rule.name}</TableCell>
                  <TableCell>
                    <Badge intent={rule.effect === 'DECLINE' ? 'danger' : 'pending'} size="sm">
                      {rule.effect.toLowerCase()}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{rule.failureMessage}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Fees
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fee</TableHead>
                  <TableHead>When</TableHead>
                  <TableHead numeric>Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.fees.map((fee) => (
                  <TableRow key={fee.id}>
                    <TableCell>{fee.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {fee.timing.toLowerCase().replace(/_/g, ' ')}
                    </TableCell>
                    <TableCell numeric>
                      {fee.rate ? (
                        <PercentageDisplay value={fee.rate} />
                      ) : fee.amount ? (
                        <MoneyDisplay value={{ amount: fee.amount, currency }} display="none" />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              Required documents
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Document</TableHead>
                  <TableHead>Mandatory</TableHead>
                  <TableHead numeric>Minimum</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.documentRequirements.map((requirement) => (
                  <TableRow key={requirement.id}>
                    <TableCell>{requirement.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {requirement.isMandatory ? 'Yes' : 'Conditional'}
                    </TableCell>
                    <TableCell numeric className="text-muted-foreground">
                      {requirement.minCount}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function VersionActions({
  version,
  permissions,
}: {
  version: NonNullable<ReturnType<typeof useProductVersion>['data']>;
  permissions: readonly string[];
}) {
  const submit = useSubmitVersion(version.id);
  const publish = usePublishVersion(version.id);
  const [reason, setReason] = React.useState('');

  const canSubmit = permissions.includes('product.update') && version.status === 'DRAFT';
  const canPublish = permissions.includes('product.approve') && version.status === 'PENDING_APPROVAL';

  if (!canSubmit && !canPublish) return null;

  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      {submit.isError ? (
        <Alert intent="danger" title="Could not submit">
          {submit.error.message}
        </Alert>
      ) : null}
      {publish.isError ? (
        <Alert intent="danger" title="Could not publish">
          {publish.error.message}
        </Alert>
      ) : null}

      {canSubmit ? (
        <Button loading={submit.isPending} onClick={() => submit.mutate()}>
          <Send className="size-4" />
          Submit for approval
        </Button>
      ) : null}

      {canPublish ? (
        <Card>
          <CardContent className="flex flex-col gap-3 py-4">
            <FormField
              label="Reason for the change"
              htmlFor="change-reason"
              required
              description="The only durable record of why every loan written from now on is priced this way."
            >
              <Input
                id="change-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </FormField>
            <Button
              variant="success"
              loading={publish.isPending}
              disabled={reason.trim().length < 8}
              onClick={() => publish.mutate({ changeReason: reason.trim() })}
            >
              <Check className="size-4" />
              Put into force
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function EditForm({
  version,
}: {
  version: NonNullable<ReturnType<typeof useProductVersion>['data']>;
}) {
  const update = useUpdateVersion(version.id);

  const [rate, setRate] = React.useState(version.pricing.baseAnnualRate);
  const [minAmount, setMinAmount] = React.useState(version.amount.min);
  const [maxAmount, setMaxAmount] = React.useState(version.amount.max);
  const [maxDti, setMaxDti] = React.useState(version.thresholds.maxDebtToIncomeRatio);

  const fieldErrors = update.error?.fieldErrors() ?? {};

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="text-base">
          Edit draft
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {update.isError ? (
          <Alert intent="danger" title="Could not save">
            {update.error.message}
          </Alert>
        ) : null}
        {update.isSuccess ? <Alert intent="success" title="Saved">Draft updated.</Alert> : null}

        <div className="grid gap-4 sm:grid-cols-4">
          <FormField
            label="Base annual rate"
            htmlFor="rate"
            description="A decimal, so 0.21 is 21%."
            error={fieldErrors['baseAnnualRate']}
          >
            <Input id="rate" value={rate} onChange={(event) => setRate(event.target.value)} />
          </FormField>
          <FormField label="Minimum amount" htmlFor="min-amount" error={fieldErrors['minAmount']}>
            <Input
              id="min-amount"
              value={minAmount}
              onChange={(event) => setMinAmount(event.target.value)}
            />
          </FormField>
          <FormField label="Maximum amount" htmlFor="max-amount" error={fieldErrors['maxAmount']}>
            <Input
              id="max-amount"
              value={maxAmount}
              onChange={(event) => setMaxAmount(event.target.value)}
            />
          </FormField>
          <FormField
            label="Max debt-to-income"
            htmlFor="max-dti"
            error={fieldErrors['maxDebtToIncomeRatio']}
          >
            <Input id="max-dti" value={maxDti} onChange={(event) => setMaxDti(event.target.value)} />
          </FormField>
        </div>

        <div>
          <Button
            loading={update.isPending}
            onClick={() =>
              update.mutate({
                baseAnnualRate: rate,
                minAmount,
                maxAmount,
                maxDebtToIncomeRatio: maxDti,
              })
            }
          >
            Save draft
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
