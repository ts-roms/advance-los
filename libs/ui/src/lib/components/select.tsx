import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../utils/cn';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  options: readonly SelectOption[];
  /** Shown as a disabled first option when the value is empty. */
  placeholder?: string;
  invalid?: boolean;
}

/**
 * A native `select`.
 *
 * Deliberately not a listbox built from divs. A native select gets the
 * platform's own keyboard handling, type-ahead, and — on a phone — the system
 * picker, all of which a custom implementation has to rebuild and usually
 * rebuilds incompletely. Staff filter bars and enumerated fields are exactly
 * the case a native select is good at; the styling gap is one chevron.
 */
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, options, placeholder, invalid, value, ...props },
  ref,
) {
  return (
    <div className="relative">
      <select
        ref={ref}
        value={value}
        aria-invalid={invalid || undefined}
        className={cn(
          'h-9 w-full appearance-none rounded-md border border-input bg-card py-1 pl-3 pr-9',
          'text-sm shadow-xs transition-colors',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          'disabled:cursor-not-allowed disabled:opacity-50',
          invalid && 'border-danger',
          className,
        )}
        {...props}
      >
        {placeholder ? (
          // `value=""` rather than omitted, so a controlled empty value matches
          // this option instead of silently falling through to the first real
          // one — which would show a filter as active when it is not.
          <option value="">{placeholder}</option>
        ) : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
});
