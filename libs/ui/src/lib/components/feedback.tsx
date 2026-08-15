import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '../utils/cn';

// -----------------------------------------------------------------------------
// Alert
// -----------------------------------------------------------------------------

const alertVariants = cva('relative flex gap-3 rounded-lg border p-4 text-sm', {
  variants: {
    intent: {
      info: 'border-info-border bg-info-subtle text-info-text',
      success: 'border-success-border bg-success-subtle text-success-text',
      warning: 'border-warning-border bg-warning-subtle text-warning-text',
      danger: 'border-danger-border bg-danger-subtle text-danger-text',
      neutral: 'border-border bg-muted text-foreground',
    },
  },
  defaultVariants: { intent: 'info' },
});

const ALERT_ICON: Record<string, LucideIcon> = {
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  danger: AlertCircle,
  neutral: Info,
};

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  title?: string;
  icon?: LucideIcon | null;
}

export function Alert({ className, intent = 'info', title, icon, children, ...props }: AlertProps) {
  const Icon = icon === null ? null : (icon ?? ALERT_ICON[intent ?? 'info']);

  return (
    <div
      // `alert` interrupts a screen reader immediately and is right for errors;
      // for anything else it is a rude interruption, so lower-urgency intents
      // use `status`, which waits for a pause.
      role={intent === 'danger' ? 'alert' : 'status'}
      className={cn(alertVariants({ intent }), className)}
      {...props}
    >
      {Icon ? <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : null}
      <div className="flex-1 space-y-1">
        {title ? <p className="font-medium leading-none">{title}</p> : null}
        {children ? <div className="text-sm opacity-90">{children}</div> : null}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Skeleton
// -----------------------------------------------------------------------------

/**
 * A loading placeholder.
 *
 * `aria-hidden` is deliberate: a screen reader should hear "loading" once from
 * the region's `aria-busy`, not a stream of empty boxes. The visual placeholder
 * is for sighted users only.
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded-md bg-muted', className)}
      {...props}
    />
  );
}

/** Skeleton shaped like a table, for the staff queues. */
export function TableSkeleton({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div className="space-y-2" role="status" aria-busy="true" aria-label="Loading">
      <div className="flex gap-4 border-b border-border pb-2">
        {Array.from({ length: columns }, (_, i) => (
          <Skeleton key={i} className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <div key={rowIndex} className="flex gap-4 py-2">
          {Array.from({ length: columns }, (_, columnIndex) => (
            <Skeleton key={columnIndex} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Empty state
// -----------------------------------------------------------------------------

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  /**
   * What the user can do about it.
   *
   * Required rather than optional on purpose. "No results" tells someone nothing
   * they did not already know; the useful half of an empty state is the next
   * step, and making it mandatory stops it being skipped.
   */
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-6 py-12 text-center',
        className,
      )}
    >
      {Icon ? (
        <div className="rounded-full bg-muted p-3">
          <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
        </div>
      ) : null}
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="mx-auto max-w-sm text-sm text-muted-foreground">{description}</p>
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Separator
// -----------------------------------------------------------------------------

export function Separator({
  className,
  orientation = 'horizontal',
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { orientation?: 'horizontal' | 'vertical' }) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      className={cn(
        'shrink-0 bg-border',
        orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px',
        className,
      )}
      {...props}
    />
  );
}
