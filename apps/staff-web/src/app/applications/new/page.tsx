'use client';

import * as React from 'react';
import { CheckCircle2, CircleAlert, Search } from 'lucide-react';
import {
  useCreateApplication,
  useCustomerSearch,
  useProductTerms,
  useProducts,
  useQuote,
  useSubmitApplication,
} from '@los/api-client';
import type { CustomerResponse } from '@los/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  FieldValue,
  FormField,
  Input,
  MoneyDisplay,
  PercentageDisplay,
  Separator,
  Skeleton,
  Stepper,
  type StepDefinition,
} from '@los/ui';

/**
 * New application.
 *
 * Every step below is driven by the API rather than by anything hard-coded
 * here: the product list, the amount and term bounds, the live quotation, the
 * wizard steps, and the submission blockers all come from the server. This
 * screen renders what the platform says a given product needs — which is the
 * whole point of the product engine.
 */
export default function NewApplicationPage() {
  const [productCode, setProductCode] = React.useState<string | null>(null);
  const [customer, setCustomer] = React.useState<CustomerResponse | null>(null);
  const [amount, setAmount] = React.useState('');
  const [termMonths, setTermMonths] = React.useState<number | null>(null);
  const [applicationId, setApplicationId] = React.useState<string | null>(null);

  const products = useProducts();
  const terms = useProductTerms(productCode);
  const createApplication = useCreateApplication();
  const submit = useSubmitApplication(applicationId ?? '');

  // Quote only once the inputs are plausible. Firing on every keystroke would
  // build a full amortisation schedule per character and exhaust the quote
  // endpoint's rate limit within a few seconds of typing.
  const debouncedAmount = useDebounced(amount, 400);
  const quote = useQuote(productCode, debouncedAmount, termMonths ?? 0, {
    enabled: Boolean(productCode && debouncedAmount && termMonths),
  });

  const created = createApplication.data;

  const steps: StepDefinition[] = React.useMemo(() => {
    if (created) {
      // Once the application exists, the server owns the step list and their
      // completion state.
      return created.steps.map((step) => ({
        id: step.id,
        label: step.label,
        state: step.state as StepDefinition['state'],
        navigable: step.navigable,
      }));
    }

    return [
      { id: 'PRODUCT', label: 'Product', state: productCode ? 'complete' : 'current', navigable: true },
      {
        id: 'CUSTOMER',
        label: 'Customer',
        state: customer ? 'complete' : productCode ? 'current' : 'upcoming',
        navigable: Boolean(productCode),
      },
      {
        id: 'AMOUNT',
        label: 'Amount and term',
        state: quote.data ? 'complete' : customer ? 'current' : 'upcoming',
        navigable: Boolean(customer),
      },
      {
        id: 'REVIEW',
        label: 'Review',
        state: quote.data ? 'current' : 'upcoming',
        navigable: Boolean(quote.data),
      },
    ];
  }, [created, productCode, customer, quote.data]);

  return (
    <main id="main" className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      <header className="mb-6 space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">New application</h1>
        <p className="text-sm text-muted-foreground">
          Start a loan application on behalf of a customer.
        </p>
      </header>

      <div className="mb-8 rounded-lg border border-border bg-card p-4">
        <Stepper steps={steps} />
      </div>

      <div className="flex flex-col gap-6">
        {/* --- Product ------------------------------------------------------ */}
        <Card>
          <CardHeader>
            <CardTitle as="h2">1. Product</CardTitle>
          </CardHeader>
          <CardContent>
            {products.isLoading ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-16" />
                ))}
              </div>
            ) : products.isError ? (
              <Alert intent="danger" title="Could not load products">
                {products.error.message}
              </Alert>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {products.data?.items.map((product) => {
                  const selected = product.code === productCode;
                  return (
                    <button
                      key={product.code}
                      type="button"
                      onClick={() => {
                        setProductCode(product.code);
                        // The term list is product-specific, so a term chosen
                        // for the previous product is not necessarily offered
                        // by this one.
                        setTermMonths(null);
                      }}
                      aria-pressed={selected}
                      className={[
                        'rounded-md border p-3 text-left transition-colors',
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                        selected
                          ? 'border-primary bg-primary-subtle'
                          : 'border-border hover:border-primary/40',
                      ].join(' ')}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{product.name}</span>
                        {selected ? <CheckCircle2 className="size-4 text-primary" /> : null}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {product.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* --- Customer ----------------------------------------------------- */}
        {productCode ? (
          <CustomerPicker selected={customer} onSelect={setCustomer} />
        ) : null}

        {/* --- Amount and term ---------------------------------------------- */}
        {productCode && customer ? (
          <Card>
            <CardHeader>
              <CardTitle as="h2">3. Amount and term</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {terms.isLoading ? (
                <Skeleton className="h-24" />
              ) : terms.data ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      label="Loan amount"
                      htmlFor="amount"
                      required
                      description={`Between ${terms.data.amount.min} and ${terms.data.amount.max} ${terms.data.currency}.`}
                      error={quote.error?.statusCode === 422 ? quote.error.message : undefined}
                    >
                      {/* `inputMode="decimal"` gives a numeric keypad on mobile
                          while keeping the value a string — the amount must
                          never round-trip through a JS number. */}
                      <Input
                        inputMode="decimal"
                        placeholder="0.00"
                        leading="₱"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ''))}
                      />
                    </FormField>

                    <fieldset>
                      <legend className="mb-1.5 text-sm font-medium">Repayment term</legend>
                      <div className="flex flex-wrap gap-2">
                        {terms.data.term.allowedMonths.map((months) => (
                          <button
                            key={months}
                            type="button"
                            onClick={() => setTermMonths(months)}
                            aria-pressed={months === termMonths}
                            className={[
                              'rounded-md border px-3 py-1.5 text-sm transition-colors',
                              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                              months === termMonths
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border hover:border-primary/40',
                            ].join(' ')}
                          >
                            {months} mo
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  </div>

                  {quote.isFetching ? <Skeleton className="h-32" /> : null}
                  {quote.data ? <QuoteSummary quote={quote.data} /> : null}
                </>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {/* --- Create / review ---------------------------------------------- */}
        {quote.data && customer && productCode ? (
          <Card>
            <CardHeader>
              <CardTitle as="h2">4. Review and start</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {createApplication.isError ? (
                <Alert intent="danger" title="Could not start the application">
                  {createApplication.error.message}
                </Alert>
              ) : null}

              {!created ? (
                <Button
                  size="touch"
                  loading={createApplication.isPending}
                  loadingText="Starting"
                  onClick={() =>
                    createApplication.mutate(
                      {
                        productCode,
                        customerId: customer.id,
                        requestedAmount: quote.data.amount,
                        requestedTermMonths: quote.data.termMonths,
                      },
                      { onSuccess: (application) => setApplicationId(application.id) },
                    )
                  }
                >
                  Start application
                </Button>
              ) : (
                <div className="space-y-4">
                  <Alert intent="success" title={`Application ${created.applicationNumber} started`}>
                    Saved as a draft. Complete the remaining steps before submitting.
                  </Alert>

                  <ReadinessPanel
                    issues={created.readiness.issues}
                    ready={created.readiness.ready}
                  />

                  <Button
                    variant="primary"
                    loading={submit.isPending}
                    loadingText="Submitting"
                    disabled={!created.readiness.ready}
                    onClick={() => submit.mutate()}
                  >
                    Submit for assessment
                  </Button>

                  {submit.isError ? (
                    <Alert intent="warning" title="Not ready to submit">
                      {/* `fieldErrors()` is on the shared error base, so this
                          renders whether the failure came from the API or from
                          the network — the distinction that previously crashed
                          this page. */}
                      <ul className="mt-1 list-inside list-disc space-y-0.5">
                        {Object.entries(submit.error.fieldErrors())
                          .slice(0, 8)
                          .map(([field, message]) => (
                            <li key={field}>{message}</li>
                          ))}
                        {Object.keys(submit.error.fieldErrors()).length === 0 ? (
                          <li>{submit.error.message}</li>
                        ) : null}
                      </ul>
                    </Alert>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </main>
  );
}

// -----------------------------------------------------------------------------

function CustomerPicker({
  selected,
  onSelect,
}: {
  selected: CustomerResponse | null;
  onSelect: (customer: CustomerResponse) => void;
}) {
  const [term, setTerm] = React.useState('');
  const debounced = useDebounced(term, 300);
  const search = useCustomerSearch(debounced);

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">2. Customer</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <FormField
          label="Find a customer"
          htmlFor="customer-search"
          description="Search by surname or customer number."
        >
          <Input
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="e.g. Ferrer or CUS-000001"
            leading={<Search className="size-3.5" />}
          />
        </FormField>

        {selected ? (
          <div className="flex items-center justify-between gap-3 rounded-md border border-success-border bg-success-subtle px-3 py-2">
            <span className="text-sm">
              <span className="font-medium">
                {selected.firstName} {selected.lastName}
              </span>
              <span className="text-muted-foreground"> · {selected.customerNumber}</span>
            </span>
            <Badge intent={selected.kycStatus === 'VERIFIED' ? 'success' : 'pending'}>
              KYC {selected.kycStatus.toLowerCase().replace(/_/g, ' ')}
            </Badge>
          </div>
        ) : null}

        {search.isFetching ? <Skeleton className="h-10" /> : null}

        {search.data && search.data.items.length === 0 && debounced.length >= 2 ? (
          <EmptyState
            title="No matching customer"
            description="Check the spelling, or create the customer record first."
          />
        ) : null}

        {search.data && search.data.items.length > 0 ? (
          <ul className="divide-y divide-border rounded-md border border-border">
            {search.data.items.map((candidate) => (
              <li key={candidate.id}>
                <button
                  type="button"
                  onClick={() => onSelect(candidate)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="text-sm">
                    {candidate.firstName} {candidate.lastName}
                    <span className="block text-xs text-muted-foreground">
                      {candidate.customerNumber} · {candidate.email}
                    </span>
                  </span>
                  <Badge intent="neutral">{candidate.status.toLowerCase().replace(/_/g, ' ')}</Badge>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}

function QuoteSummary({
  quote,
}: {
  quote: {
    currency: string;
    instalment: string;
    totalInterest: string;
    totalRepayable: string;
    netProceeds: string;
    annualRate: string;
    effectiveAnnualRate: string;
    fees: { name: string; amount: string; timing: string }[];
  };
}) {
  const currency = quote.currency as 'PHP';

  return (
    <div className="rounded-md border border-border bg-muted/40 p-4">
      <dl className="grid gap-4 sm:grid-cols-3">
        <FieldValue label="Monthly payment">
          <MoneyDisplay value={{ amount: quote.instalment, currency }} size="lg" />
        </FieldValue>
        <FieldValue label="Nominal rate">
          <PercentageDisplay value={quote.annualRate} />
        </FieldValue>
        <FieldValue
          label="Effective rate"
          hint="Includes fees — the comparable figure."
        >
          <PercentageDisplay value={quote.effectiveAnnualRate} />
        </FieldValue>
      </dl>

      <Separator className="my-3" />

      <dl className="grid gap-4 sm:grid-cols-3">
        <FieldValue label="Total interest">
          <MoneyDisplay value={{ amount: quote.totalInterest, currency }} />
        </FieldValue>
        <FieldValue label="Total repayable">
          <MoneyDisplay value={{ amount: quote.totalRepayable, currency }} />
        </FieldValue>
        <FieldValue
          label="Net proceeds"
          hint="What the customer actually receives after deductions."
        >
          <MoneyDisplay value={{ amount: quote.netProceeds, currency }} />
        </FieldValue>
      </dl>

      {quote.fees.length > 0 ? (
        <>
          <Separator className="my-3" />
          <p className="mb-2 text-xs font-medium text-muted-foreground">Fees</p>
          <ul className="space-y-1">
            {quote.fees.map((fee) => (
              <li key={fee.name} className="flex justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{fee.name}</span>
                <MoneyDisplay value={{ amount: fee.amount, currency }} size="sm" />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function ReadinessPanel({
  issues,
  ready,
}: {
  issues: { code: string; message: string; stepId?: string }[];
  ready: boolean;
}) {
  if (ready) {
    return (
      <Alert intent="success" title="Ready to submit">
        Everything this product requires has been provided.
      </Alert>
    );
  }

  // Grouped by step so an officer sees where to go, rather than a flat list of
  // twenty-three sentences.
  const byStep = new Map<string, string[]>();
  for (const issue of issues) {
    const key = issue.stepId ?? 'application';
    byStep.set(key, [...(byStep.get(key) ?? []), issue.message]);
  }

  return (
    <div className="rounded-md border border-warning-border bg-warning-subtle p-4">
      <p className="flex items-center gap-2 text-sm font-medium text-warning-text">
        <CircleAlert className="size-4" aria-hidden="true" />
        {issues.length} item{issues.length === 1 ? '' : 's'} outstanding
      </p>
      <div className="mt-3 space-y-3">
        {[...byStep.entries()].map(([step, messages]) => (
          <div key={step}>
            <p className="text-xs font-semibold uppercase tracking-wide text-warning-text/80">
              {step.replace(/_/g, ' ')}
            </p>
            <ul className="mt-1 list-inside list-disc space-y-0.5 text-sm text-warning-text">
              {messages.slice(0, 6).map((message, index) => (
                <li key={index}>{message}</li>
              ))}
              {messages.length > 6 ? (
                <li className="list-none text-xs opacity-80">
                  and {messages.length - 6} more
                </li>
              ) : null}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Delays a value so a query fires on a pause in typing, not on every keystroke. */
function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = React.useState(value);

  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
