import * as React from 'react';
import { Slot } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '../utils/cn';

const buttonVariants = cva(
  // `disabled:pointer-events-none` would also suppress the tooltip explaining
  // *why* a button is disabled, so pointer events stay enabled and the visual
  // affordance is carried by opacity plus the real `disabled` attribute — which
  // is what assistive technology reads anyway.
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md',
    'text-sm font-medium transition-colors',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
    'disabled:opacity-50 disabled:cursor-not-allowed',
    "[&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground hover:bg-primary-hover shadow-xs',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-accent shadow-xs',
        outline: 'border border-input bg-card hover:bg-accent hover:text-accent-foreground shadow-xs',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
        // Reserved for irreversible actions — rejecting an application, revoking
        // access. Deliberately distinct from `outline` so a destructive control
        // is never one careless copy-paste away from looking ordinary.
        destructive: 'bg-danger text-danger-foreground hover:bg-danger/90 shadow-xs',
        success: 'bg-success text-success-foreground hover:bg-success/90 shadow-xs',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        // 36px: comfortable in dense staff tables while still meeting the 24px
        // WCAG 2.2 minimum target size with margin to spare.
        md: 'h-9 px-4',
        lg: 'h-10 px-6',
        // Touch-friendly, used in the customer portal wizard where the primary
        // action must be easy to hit one-handed on a phone.
        touch: 'h-11 px-6 text-base',
        icon: 'size-9',
        'icon-sm': 'size-8',
      },
      fullWidth: {
        true: 'w-full',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** Renders as the single child element instead of a `button`. */
  asChild?: boolean;
  /**
   * Shows a spinner and blocks activation.
   *
   * Every button that triggers a mutation should drive this from the mutation's
   * pending state. In an origination flow a double-submitted application is a
   * duplicate credit file and a duplicate bureau inquiry, so suppressing the
   * second click matters — the API's idempotency keys are the backstop, not the
   * first line of defence.
   */
  loading?: boolean;
  /** Announced to screen readers while `loading`. */
  loadingText?: string;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, fullWidth, asChild = false, loading = false, loadingText, children, disabled, ...props },
  ref,
) {
  const Component = asChild ? Slot.Root : 'button';

  return (
    <Component
      ref={ref}
      className={cn(buttonVariants({ variant, size, fullWidth }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {/* The visible label stays put so the button does not change width
              mid-interaction; the status text is for screen readers only. */}
          <span className="sr-only" role="status">
            {loadingText ?? 'Working'}
          </span>
          {children}
        </>
      ) : (
        children
      )}
    </Component>
  );
});

export { buttonVariants };
