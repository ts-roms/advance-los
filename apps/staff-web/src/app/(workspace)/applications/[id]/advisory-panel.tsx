'use client';

import * as React from 'react';
import type { RecordedCreditResponse } from '@los/api-client';
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle, Separator } from '@los/ui';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';

type Assessment = RecordedCreditResponse['assessments'][number];

/**
 * The model's recommendation, beside the decision and never inside it.
 *
 * Everything on this panel is read from the stored assessment. Nothing is
 * recomputed for display, because a retrained or re-versioned model would then
 * quietly restate what an earlier version had said about a file that was already
 * decided — the exact failure ADR-0006 exists to prevent.
 *
 * The panel is designed to be hard to mistake for a decision:
 *
 * - It says "advisory" in the heading, not in a footnote.
 * - It shows what the *policy* concluded next to what the model thought, so the
 *   two are visibly separate things.
 * - It leads with the uncalibrated warning where that applies, because a
 *   probability from an unfitted scorecard is an ordering, not a rate, and an
 *   analyst quoting it to a customer would be quoting a number that does not
 *   mean what it appears to mean.
 */
export function AdvisoryPanel({ assessment }: { assessment: Assessment }) {
  const model = assessment.model;

  // No scorer ran. Said plainly rather than by omission: "no recommendation" and
  // "the model was not consulted" are different facts, and a blank space where a
  // panel would be reads as the first when it is the second.
  if (!model) {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Model recommendation
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            No model ran for this assessment. It was decided on deterministic policy alone, which
            is a supported configuration — the decision is unaffected.
          </p>
        </CardContent>
      </Card>
    );
  }

  const explanation = model.explanation;
  const recommendation = explanation?.recommendation ?? 'UNKNOWN';
  const attributions = explanation?.attributions ?? [];
  const uncalibrated = explanation?.calibrated === false;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle as="h2" className="text-base">
            Model recommendation{' '}
            <Badge intent="info" className="ml-1 align-middle">
              advisory
            </Badge>
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            A model may send a file to a person. It never approves or declines one.
          </p>
        </div>
        <Badge intent={recommendationIntent(recommendation)}>
          {recommendation.toLowerCase()}
        </Badge>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {uncalibrated ? (
          <Alert intent="warning" title="This score is not calibrated">
            The coefficients behind it are hand-specified rather than fitted against observed
            defaults. Treat it as a ranking of files for attention — not as a default rate, and not
            as something to quote to a customer.
          </Alert>
        ) : null}

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field label="Model">{model.name}</Field>
          <Field label="Version">{model.version ?? '—'}</Field>
          <Field label="Score" hint="Modelled probability of default.">
            {model.score ? formatProbability(model.score) : '—'}
          </Field>
          <Field label="Baseline" hint="Before any feature moved it.">
            {explanation?.baseline ? formatProbability(explanation.baseline) : '—'}
          </Field>
        </div>

        {attributions.length > 0 ? (
          <div>
            <Separator className="mb-3" />
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              What moved the score
            </h3>
            <p className="mb-3 text-xs text-muted-foreground">
              Each factor&apos;s contribution in log-odds. Together with the baseline they reproduce
              the score above — an explanation that does not add up is not an explanation.
            </p>

            <ul className="flex flex-col gap-1.5">
              {[...attributions]
                // Largest effect first: an explanation is read from the top, and
                // the factor that mattered most should be the one read first.
                .sort((a, b) => Math.abs(Number(b.contribution)) - Math.abs(Number(a.contribution)))
                .map((attribution) => (
                  <li
                    key={attribution.feature}
                    className="flex items-baseline justify-between gap-3 text-sm"
                  >
                    <span className="flex items-center gap-2">
                      <DirectionIcon direction={attribution.direction} />
                      <span>{featureLabel(attribution.feature)}</span>
                      <span className="text-xs text-muted-foreground">
                        {String(attribution.value ?? '—')}
                      </span>
                    </span>
                    <span
                      className={
                        attribution.direction === 'INCREASES_RISK'
                          ? 'font-mono text-xs text-danger-text'
                          : attribution.direction === 'REDUCES_RISK'
                            ? 'font-mono text-xs text-success-text'
                            : 'font-mono text-xs text-muted-foreground'
                      }
                    >
                      {signed(attribution.contribution)}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        ) : null}

        {explanation?.inputHash ? (
          <p className="text-xs text-muted-foreground">
            Input fingerprint <span className="font-mono">{explanation.inputHash}</span> — the same
            inputs under {model.version} will always produce this score.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function DirectionIcon({ direction }: { direction: string }) {
  if (direction === 'INCREASES_RISK') {
    return <ArrowUp className="size-3.5 shrink-0 text-danger" aria-label="Increases risk" />;
  }
  if (direction === 'REDUCES_RISK') {
    return <ArrowDown className="size-3.5 shrink-0 text-success" aria-label="Reduces risk" />;
  }
  return <Minus className="size-3.5 shrink-0 text-muted-foreground" aria-label="No effect" />;
}

function recommendationIntent(recommendation: string) {
  switch (recommendation) {
    case 'FAVOURABLE':
      return 'success' as const;
    case 'ADVERSE':
      return 'danger' as const;
    case 'NEUTRAL':
      return 'neutral' as const;
    default:
      return 'neutral' as const;
  }
}

/** A probability as a percentage, at the precision the score is stored to. */
function formatProbability(value: string): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return '—';
  return `${(parsed * 100).toFixed(2)}%`;
}

function signed(contribution: string): string {
  const parsed = Number(contribution);
  if (!Number.isFinite(parsed)) return contribution;
  return `${parsed >= 0 ? '+' : ''}${parsed.toFixed(3)}`;
}

const FEATURE_LABELS: Record<string, string> = {
  debtToIncomeRatio: 'Debt-to-income',
  debtServiceCoverage: 'Headroom over instalment',
  employmentTenureYears: 'Employment tenure',
  employmentType: 'Employment type',
  loanToAnnualIncome: 'Loan vs annual income',
  termYears: 'Term',
  applicantAge: 'Age',
};

function featureLabel(feature: string): string {
  return FEATURE_LABELS[feature] ?? feature;
}
