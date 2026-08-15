import * as React from 'react';
import { Check, Lock } from 'lucide-react';
import { cn } from '../utils/cn';

export type StepState = 'complete' | 'current' | 'upcoming' | 'blocked';

export interface StepDefinition {
  id: string;
  label: string;
  /** Shown beneath the label on the vertical variant. */
  description?: string;
  state: StepState;
  /**
   * Whether the user may jump straight here.
   *
   * The wizard is product-driven: which steps exist at all depends on the
   * selected product (a personal loan has no collateral step). Navigability is
   * decided by the caller from real completion state, never inferred from index
   * order — otherwise a customer returning to a part-finished application is
   * silently allowed into a step whose prerequisites are not met.
   */
  navigable?: boolean;
}

export interface StepperProps {
  steps: readonly StepDefinition[];
  orientation?: 'horizontal' | 'vertical';
  onStepSelect?: (stepId: string) => void;
  className?: string;
}

/**
 * Progress through a multi-step flow.
 *
 * Rendered as an ordered list inside a labelled `nav`, so a screen-reader user
 * can enumerate the steps and hear how many there are — a plain row of styled
 * divs conveys none of that. The current step carries `aria-current="step"`.
 *
 * Completion is never signalled by colour alone: a completed step shows a tick,
 * a blocked step shows a padlock, and both carry text.
 */
export function Stepper({
  steps,
  orientation = 'horizontal',
  onStepSelect,
  className,
}: StepperProps) {
  const currentIndex = steps.findIndex((step) => step.state === 'current');

  return (
    <nav
      aria-label={`Application progress, step ${currentIndex + 1} of ${steps.length}`}
      className={className}
    >
      <ol
        className={cn(
          orientation === 'horizontal'
            ? 'flex w-full items-center gap-1 overflow-x-auto'
            : 'flex flex-col gap-1',
        )}
      >
        {steps.map((step, index) => {
          const isLast = index === steps.length - 1;
          const interactive = Boolean(onStepSelect) && step.navigable === true;

          const indicator = (
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition-colors',
                step.state === 'complete' && 'border-success bg-success text-success-foreground',
                step.state === 'current' && 'border-primary bg-primary text-primary-foreground',
                step.state === 'upcoming' && 'border-border bg-card text-muted-foreground',
                step.state === 'blocked' && 'border-border bg-muted text-muted-foreground',
              )}
            >
              {step.state === 'complete' ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : step.state === 'blocked' ? (
                <Lock className="size-3" aria-hidden="true" />
              ) : (
                index + 1
              )}
            </span>
          );

          const labels = (
            <span className={cn('flex flex-col text-left', orientation === 'horizontal' && 'min-w-0')}>
              <span
                className={cn(
                  'truncate text-sm',
                  step.state === 'current' ? 'font-semibold text-foreground' : 'text-muted-foreground',
                )}
              >
                {step.label}
              </span>
              {step.description && orientation === 'vertical' ? (
                <span className="text-xs text-muted-foreground">{step.description}</span>
              ) : null}
              {/* State as text, so it is available to assistive technology and
                  does not depend on reading the icon or the colour. */}
              <span className="sr-only">
                {step.state === 'complete'
                  ? ' (completed)'
                  : step.state === 'current'
                    ? ' (current step)'
                    : step.state === 'blocked'
                      ? ' (locked — finish the earlier steps first)'
                      : ' (not yet started)'}
              </span>
            </span>
          );

          return (
            <li
              key={step.id}
              aria-current={step.state === 'current' ? 'step' : undefined}
              className={cn(
                'flex items-center gap-2',
                orientation === 'horizontal' ? 'min-w-0 flex-1' : 'w-full',
              )}
            >
              {interactive ? (
                <button
                  type="button"
                  onClick={() => onStepSelect?.(step.id)}
                  className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {indicator}
                  {labels}
                </button>
              ) : (
                <span className="flex min-w-0 items-center gap-2 px-1 py-1">
                  {indicator}
                  {labels}
                </span>
              )}

              {!isLast && orientation === 'horizontal' ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-px min-w-4 flex-1',
                    step.state === 'complete' ? 'bg-success' : 'bg-border',
                  )}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// -----------------------------------------------------------------------------
// Timeline
// -----------------------------------------------------------------------------

export interface TimelineEntry {
  id: string;
  title: string;
  description?: string;
  timestamp: string;
  actor?: string;
  intent?: 'success' | 'pending' | 'danger' | 'info' | 'neutral';
  icon?: React.ReactNode;
}

export interface TimelineProps {
  entries: readonly TimelineEntry[];
  className?: string;
}

/**
 * A chronological trail — application status history, approval actions, audit.
 *
 * Timestamps render inside a `<time dateTime>` so the machine-readable instant
 * survives alongside the formatted text. Entries are expected newest-first.
 */
export function Timeline({ entries, className }: TimelineProps) {
  return (
    <ol className={cn('relative flex flex-col', className)}>
      {entries.map((entry, index) => {
        const isLast = index === entries.length - 1;

        return (
          <li key={entry.id} className="flex gap-3 pb-4 last:pb-0">
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border',
                  {
                    success: 'border-success-border bg-success-subtle text-success-text',
                    pending: 'border-warning-border bg-warning-subtle text-warning-text',
                    danger: 'border-danger-border bg-danger-subtle text-danger-text',
                    info: 'border-info-border bg-info-subtle text-info-text',
                    neutral: 'border-border bg-muted text-muted-foreground',
                  }[entry.intent ?? 'neutral'],
                )}
              >
                {entry.icon ?? <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
              </span>
              {!isLast ? <span className="mt-1 w-px flex-1 bg-border" aria-hidden="true" /> : null}
            </div>

            <div className="flex-1 space-y-0.5 pt-0.5">
              <p className="text-sm font-medium text-foreground">{entry.title}</p>
              {entry.description ? (
                <p className="text-sm text-muted-foreground">{entry.description}</p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                <time dateTime={entry.timestamp}>
                  {new Date(entry.timestamp).toLocaleString('en-PH', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
                {entry.actor ? <span> · {entry.actor}</span> : null}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
