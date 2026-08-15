import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import {
  APPLICATION_STATUS_PRESENTATION,
  DOCUMENT_STATUS_PRESENTATION,
  KYC_STATUS_PRESENTATION,
  RISK_GRADE_PRESENTATION,
  type StatusIntent,
  type ApplicationStatus,
  type DocumentStatus,
  type KycStatus,
  type RiskGrade,
} from '@los/shared';
import { cn } from '../utils/cn';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
  {
    variants: {
      intent: {
        success: 'border-success-border bg-success-subtle text-success-text',
        pending: 'border-warning-border bg-warning-subtle text-warning-text',
        danger: 'border-danger-border bg-danger-subtle text-danger-text',
        info: 'border-info-border bg-info-subtle text-info-text',
        neutral: 'border-neutral-border bg-neutral-subtle text-neutral-text',
      },
      size: {
        sm: 'px-2 py-0 text-[11px]',
        md: 'px-2.5 py-0.5 text-xs',
      },
    },
    defaultVariants: { intent: 'neutral', size: 'md' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  /** Renders a filled dot before the label, aiding scanning in dense tables. */
  withDot?: boolean;
}

const DOT_COLOUR: Record<StatusIntent, string> = {
  success: 'bg-success',
  pending: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  neutral: 'bg-neutral-text',
};

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  { className, intent, size, withDot = false, children, ...props },
  ref,
) {
  return (
    <span ref={ref} className={cn(badgeVariants({ intent, size }), className)} {...props}>
      {withDot ? (
        <span
          className={cn('size-1.5 rounded-full', DOT_COLOUR[(intent ?? 'neutral') as StatusIntent])}
          aria-hidden="true"
        />
      ) : null}
      {children}
    </span>
  );
});

/**
 * Renders a domain status with its agreed label and colour.
 *
 * The mapping from status to intent lives in `@los/shared` beside the enum, not
 * here. Two consequences, both deliberate:
 *
 * - Adding a status to the schema without choosing an intent fails to compile,
 *   rather than rendering an unstyled badge in production.
 * - The customer portal, staff portal and admin portal cannot disagree about
 *   what "conditionally approved" looks like or is called.
 *
 * Colour is never the sole carrier of meaning: the label is always rendered, so
 * the badge remains readable to a colour-blind user and in greyscale print.
 */

export interface ApplicationStatusBadgeProps extends Omit<BadgeProps, 'intent' | 'children'> {
  status: ApplicationStatus;
  /** Adds the customer-facing explanation as a tooltip. */
  describe?: boolean;
}

export function ApplicationStatusBadge({
  status,
  describe = true,
  ...props
}: ApplicationStatusBadgeProps) {
  const presentation = APPLICATION_STATUS_PRESENTATION[status];
  return (
    <Badge
      intent={presentation.intent}
      withDot
      title={describe ? presentation.description : undefined}
      {...props}
    >
      {presentation.label}
    </Badge>
  );
}

export interface KycStatusBadgeProps extends Omit<BadgeProps, 'intent' | 'children'> {
  status: KycStatus;
}

export function KycStatusBadge({ status, ...props }: KycStatusBadgeProps) {
  const presentation = KYC_STATUS_PRESENTATION[status];
  return (
    <Badge intent={presentation.intent} withDot title={presentation.description} {...props}>
      {presentation.label}
    </Badge>
  );
}

export interface DocumentStatusBadgeProps extends Omit<BadgeProps, 'intent' | 'children'> {
  status: DocumentStatus;
}

export function DocumentStatusBadge({ status, ...props }: DocumentStatusBadgeProps) {
  const presentation = DOCUMENT_STATUS_PRESENTATION[status];
  return (
    <Badge intent={presentation.intent} withDot title={presentation.description} {...props}>
      {presentation.label}
    </Badge>
  );
}

const RISK_BAR_COLOUR: Record<RiskGrade, string> = {
  A: 'bg-risk-a',
  B: 'bg-risk-b',
  C: 'bg-risk-c',
  D: 'bg-risk-d',
  E: 'bg-risk-e',
};

const GRADES: readonly RiskGrade[] = ['A', 'B', 'C', 'D', 'E'];

export interface RiskIndicatorProps extends React.HTMLAttributes<HTMLDivElement> {
  grade: RiskGrade;
  /** Renders the five-segment scale rather than a bare badge. */
  showScale?: boolean;
}

/**
 * Displays a risk grade.
 *
 * The scale variant shows all five segments with the current one filled, because
 * "C" alone does not tell a new officer whether the scale runs to E or to J, nor
 * which end is worse. Showing the position removes that ambiguity at a glance.
 */
export function RiskIndicator({ grade, showScale = true, className, ...props }: RiskIndicatorProps) {
  const presentation = RISK_GRADE_PRESENTATION[grade];

  return (
    <div className={cn('flex items-center gap-2', className)} {...props}>
      <Badge intent={presentation.intent} title={presentation.description}>
        {presentation.label}
      </Badge>

      {showScale ? (
        <div
          className="flex items-center gap-0.5"
          role="img"
          aria-label={`Risk grade ${grade} of ${GRADES.length}: ${presentation.description}`}
        >
          {GRADES.map((candidate) => (
            <span
              key={candidate}
              className={cn(
                'h-1.5 w-4 rounded-full transition-colors',
                candidate === grade ? RISK_BAR_COLOUR[candidate] : 'bg-muted',
              )}
              aria-hidden="true"
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
