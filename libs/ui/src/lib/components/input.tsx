import * as React from 'react';
import { Label as LabelPrimitive } from 'radix-ui';
import { cn } from '../utils/cn';

export const Label = React.forwardRef<
  React.ComponentRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> & { required?: boolean }
>(function Label({ className, required, children, ...props }, ref) {
  return (
    <LabelPrimitive.Root
      ref={ref}
      className={cn('text-sm font-medium leading-none text-foreground', className)}
      {...props}
    >
      {children}
      {required ? (
        <>
          <span aria-hidden="true" className="ml-0.5 text-danger">
            *
          </span>
          {/* The asterisk alone is a convention a screen reader cannot infer. */}
          <span className="sr-only"> (required)</span>
        </>
      ) : null}
    </LabelPrimitive.Root>
  );
});

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  /**
   * Rendered inside the field on the leading edge, e.g. a currency symbol.
   *
   * Named `leading`/`trailing` rather than `prefix`/`suffix` because `prefix` is
   * already a (rarely used, RDFa) HTML attribute typed as `string`, and
   * shadowing it with a ReactNode is a type error rather than an override.
   */
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, type = 'text', invalid, leading, trailing, ...props },
  ref,
) {
  const field = (
    <input
      ref={ref}
      type={type}
      aria-invalid={invalid || undefined}
      className={cn(
        'flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-xs',
        'placeholder:text-muted-foreground',
        'focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:opacity-50',
        // Invalid state is carried by border colour *and* aria-invalid, so it is
        // conveyed to assistive technology and not only to sighted users.
        invalid && 'border-danger focus-visible:outline-danger',
        leading && 'pl-8',
        trailing && 'pr-10',
        className,
      )}
      {...props}
    />
  );

  if (!leading && !trailing) return field;

  return (
    <div className="relative">
      {leading ? (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          {leading}
        </span>
      ) : null}
      {field}
      {trailing ? (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          {trailing}
        </span>
      ) : null}
    </div>
  );
});

export interface FormFieldProps {
  label: string;
  /** Must be unique on the page — it wires label, description and error together. */
  htmlFor: string;
  required?: boolean;
  /** Guidance shown before the user makes a mistake, not after. */
  description?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Label, control, description and error as one accessible unit.
 *
 * The wiring is the point. A label that is merely positioned above an input is
 * not associated with it, and an error message rendered as loose red text is
 * never announced. This composes `htmlFor`/`id`, `aria-describedby` and
 * `role="alert"` so that a screen-reader user hears the field name, its
 * guidance, and any error — which is the difference between a form that is
 * technically usable and one that is actually completable.
 *
 * `aria-describedby` points at the description and the error together, so both
 * are read; the error is placed last because it is the more urgent of the two.
 */
export function FormField({
  label,
  htmlFor,
  required,
  description,
  error,
  children,
  className,
}: FormFieldProps) {
  const descriptionId = description ? `${htmlFor}-description` : undefined;
  const errorId = error ? `${htmlFor}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={htmlFor} required={required}>
        {label}
      </Label>

      {/* The control is cloned so callers write <FormField><Input/></FormField>
          without having to repeat the id and aria wiring by hand — the most
          commonly forgotten part of an accessible form. */}
      {React.isValidElement(children)
        ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
            id: htmlFor,
            'aria-describedby': describedBy,
            invalid: Boolean(error) || undefined,
          })
        : children}

      {description ? (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      ) : null}

      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
