'use client';

import * as React from 'react';
import {
  useDisburse,
  usePostPayment,
  type DisbursementResponse,
  type LoanAccountResponse,
  type RequestError,
} from '@los/api-client';
import { Alert, Button, Card, CardContent, FormField, Input, Select } from '@los/ui';
import { Banknote, Receipt } from 'lucide-react';

interface ServicingActionsProps {
  account: LoanAccountResponse;
  permissions: readonly string[];
}

const DISBURSEMENT_METHODS = [
  { value: 'INSTAPAY', label: 'InstaPay' },
  { value: 'PESONET', label: 'PESONet' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'CASH', label: 'Cash' },
];

const PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'INSTAPAY', label: 'InstaPay' },
  { value: 'PESONET', label: 'PESONet' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'SALARY_DEDUCTION', label: 'Salary deduction' },
  { value: 'AUTO_DEBIT', label: 'Auto-debit' },
  { value: 'OVER_THE_COUNTER', label: 'Over the counter' },
];

/**
 * One idempotency key per *attempt the user makes*, not per request.
 *
 * This is the whole point of the key. Minting one inside the mutation would
 * produce a fresh key on every retry — precisely when idempotency has to hold —
 * and the server would treat the retry as a second payout. The key is held in a
 * ref so re-renders do not disturb it, and rotated only once an attempt has
 * definitely succeeded, so the next submission is a genuinely new one.
 */
function useAttemptKey(): { key: string; rotate: () => void } {
  const ref = React.useRef<string | null>(null);
  ref.current ??= crypto.randomUUID();

  return {
    key: ref.current,
    rotate: () => {
      ref.current = crypto.randomUUID();
    },
  };
}

export function ServicingActions({ account, permissions }: ServicingActionsProps) {
  const can = (permission: string) => permissions.includes(permission);

  // Held here rather than inside the form. A successful release moves the loan
  // to ACTIVE, which unmounts the form — and with it the only confirmation the
  // officer ever gets. Losing the provider reference at the moment money moves
  // is exactly the wrong thing to lose.
  const [released, setReleased] = React.useState<{
    result: DisbursementResponse;
    beneficiary: string;
  } | null>(null);

  const showDisburse = can('disbursement.release') && account.status === 'PENDING_DISBURSEMENT';
  const showPayment = can('payment.post') && ['ACTIVE', 'OVERDUE'].includes(account.status);

  if (!showDisburse && !showPayment && !released) return null;

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      {released ? (
        <Alert
          intent={released.result.status === 'FAILED' ? 'danger' : 'success'}
          title={
            released.result.status === 'FAILED'
              ? 'Payout failed'
              : `Released — ${released.result.status.toLowerCase().replace(/_/g, ' ')}`
          }
        >
          {released.result.failureReason ??
            `${released.result.netAmount} ${released.result.currency} to ${released.beneficiary}. ` +
              `Provider reference ${released.result.providerReference}.`}
        </Alert>
      ) : null}

      {showDisburse ? <DisburseForm account={account} onReleased={setReleased} /> : null}
      {showPayment ? <PaymentForm account={account} /> : null}
    </div>
  );
}

function DisburseForm({
  account,
  onReleased,
}: {
  account: LoanAccountResponse;
  onReleased: (released: { result: DisbursementResponse; beneficiary: string }) => void;
}) {
  const disburse = useDisburse(account.id);
  const attempt = useAttemptKey();

  const [method, setMethod] = React.useState('INSTAPAY');
  const [beneficiaryName, setBeneficiaryName] = React.useState('');
  const [accountNumber, setAccountNumber] = React.useState('');
  const [bank, setBank] = React.useState('');

  const fieldErrors = disburse.error?.fieldErrors() ?? {};
  const ready = beneficiaryName.trim().length >= 2 && /^[0-9]{6,20}$/.test(accountNumber);

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 py-4">
        <h2 className="text-sm font-medium">Release funds</h2>

        {disburse.isError ? (
          <Alert intent="danger" title="Disbursement did not go through">
            {(disburse.error as RequestError).message}
          </Alert>
        ) : null}

        <FormField label="Method" htmlFor="disburse-method">
          <Select
            id="disburse-method"
            options={DISBURSEMENT_METHODS}
            value={method}
            onChange={(event) => setMethod(event.target.value)}
          />
        </FormField>

        <FormField
          label="Beneficiary name"
          htmlFor="beneficiary-name"
          required
          error={fieldErrors['beneficiaryName']}
        >
          <Input
            id="beneficiary-name"
            value={beneficiaryName}
            onChange={(event) => setBeneficiaryName(event.target.value)}
          />
        </FormField>

        <FormField
          label="Account number"
          htmlFor="beneficiary-account"
          required
          description="6 to 20 digits."
          error={fieldErrors['beneficiaryAccountNumber']}
        >
          <Input
            id="beneficiary-account"
            inputMode="numeric"
            value={accountNumber}
            onChange={(event) => setAccountNumber(event.target.value)}
          />
        </FormField>

        <FormField label="Bank" htmlFor="beneficiary-bank">
          <Input id="beneficiary-bank" value={bank} onChange={(event) => setBank(event.target.value)} />
        </FormField>

        <Button
          loading={disburse.isPending}
          loadingText="Releasing funds"
          disabled={!ready}
          onClick={() =>
            disburse.mutate(
              {
                method,
                beneficiaryName: beneficiaryName.trim(),
                beneficiaryAccountNumber: accountNumber,
                beneficiaryBank: bank.trim() || undefined,
                idempotencyKey: attempt.key,
              },
              {
                onSuccess: (result) => {
                  onReleased({ result, beneficiary: beneficiaryName.trim() });
                  attempt.rotate();
                },
              },
            )
          }
        >
          <Banknote className="size-4" />
          Release funds
        </Button>
      </CardContent>
    </Card>
  );
}

function PaymentForm({ account }: { account: LoanAccountResponse }) {
  const post = usePostPayment(account.id);
  const attempt = useAttemptKey();

  const [amount, setAmount] = React.useState('');
  const [method, setMethod] = React.useState('CASH');
  const [reference, setReference] = React.useState('');

  const fieldErrors = post.error?.fieldErrors() ?? {};
  // Mirrors the API's own pattern, so a malformed amount is caught before a
  // round trip rather than coming back as a field error.
  const ready = /^\d{1,15}(\.\d{1,4})?$/.test(amount) && Number(amount) > 0;

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 py-4">
        <h2 className="text-sm font-medium">Post a repayment</h2>

        {post.isError ? (
          <Alert intent="danger" title="Payment was not posted">
            {(post.error as RequestError).message}
          </Alert>
        ) : null}

        {post.isSuccess ? (
          <Alert intent="success" title={`Posted — ${post.data.receiptNumber}`}>
            Applied {post.data.appliedAmount} of {post.data.amount} {post.data.currency}
            {post.data.unappliedAmount !== '0'
              ? `, holding ${post.data.unappliedAmount} unapplied.`
              : '.'}
          </Alert>
        ) : null}

        <FormField
          label="Amount"
          htmlFor="payment-amount"
          required
          description="A decimal amount, up to 4 places."
          error={fieldErrors['amount']}
        >
          <Input
            id="payment-amount"
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </FormField>

        <FormField label="Method" htmlFor="payment-method">
          <Select
            id="payment-method"
            options={PAYMENT_METHODS}
            value={method}
            onChange={(event) => setMethod(event.target.value)}
          />
        </FormField>

        <FormField
          label="Reference"
          htmlFor="payment-reference"
          description="The payer's OR or bank reference."
        >
          <Input
            id="payment-reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </FormField>

        <Button
          loading={post.isPending}
          loadingText="Posting payment"
          disabled={!ready}
          onClick={() =>
            post.mutate(
              {
                amount,
                method,
                externalReference: reference.trim() || undefined,
                idempotencyKey: attempt.key,
              },
              {
                onSuccess: () => {
                  // A new key and a cleared form: the next posting is a
                  // different payment, not a retry of this one.
                  attempt.rotate();
                  setAmount('');
                  setReference('');
                },
              },
            )
          }
        >
          <Receipt className="size-4" />
          Post payment
        </Button>
      </CardContent>
    </Card>
  );
}
