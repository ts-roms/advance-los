import * as React from 'react';
import { cn } from '../utils/cn';

/**
 * A surface for grouping related information.
 *
 * Padding is deliberately modest. Enterprise screens show a customer 360 view
 * with eight or nine of these at once, and generous card padding is how a dense
 * information display turns into one that requires constant scrolling.
 */
export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function Card({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        className={cn('rounded-lg border border-border bg-card text-card-foreground shadow-xs', className)}
        {...props}
      />
    );
  },
);

export const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function CardHeader({ className, ...props }, ref) {
    return <div ref={ref} className={cn('flex flex-col gap-1 px-5 py-4', className)} {...props} />;
  },
);

export interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  /**
   * The heading level.
   *
   * Configurable because heading order must be correct for screen-reader
   * navigation, and a card's correct level depends on where it sits in the page.
   * Hard-coding `h3` produces skipped levels, which is a real accessibility
   * defect rather than a cosmetic one.
   *
   * `h1` is permitted for the case where a card *is* the page — a sign-in
   * screen, for instance — since a page with no h1 is its own defect.
   */
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5';
}

export const CardTitle = React.forwardRef<HTMLHeadingElement, CardTitleProps>(function CardTitle(
  { className, as: Component = 'h3', ...props },
  ref,
) {
  return (
    <Component
      ref={ref}
      className={cn('text-sm font-semibold leading-none tracking-tight', className)}
      {...props}
    />
  );
});

export const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(function CardDescription({ className, ...props }, ref) {
  return <p ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props} />;
});

export const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function CardContent({ className, ...props }, ref) {
    return <div ref={ref} className={cn('px-5 pb-5', className)} {...props} />;
  },
);

export const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function CardFooter({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        className={cn('flex items-center gap-2 border-t border-border px-5 py-3', className)}
        {...props}
      />
    );
  },
);

/**
 * A labelled figure — the unit staff screens are built from.
 *
 * Exists because "label above a value" is repeated dozens of times across the
 * 360 view, and doing it ad hoc produces inconsistent spacing and, more
 * importantly, inconsistent handling of the empty case. A missing value renders
 * an em dash rather than a blank, so "we do not have this" is visually distinct
 * from "this failed to load".
 */
export interface FieldValueProps {
  label: string;
  children?: React.ReactNode;
  /** Clarifies provenance or caveats, e.g. "declared, not yet verified". */
  hint?: string;
  className?: string;
}

export function FieldValue({ label, children, hint, className }: FieldValueProps) {
  const isEmpty = children === null || children === undefined || children === '';

  return (
    <div className={cn('flex flex-col gap-0.5', className)}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn('text-sm', isEmpty && 'text-muted-foreground')}>
        {isEmpty ? <span aria-label="Not provided">—</span> : children}
      </dd>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
