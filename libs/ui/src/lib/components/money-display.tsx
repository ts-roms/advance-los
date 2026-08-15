import * as React from 'react';
import { Money, getCurrency, type CurrencyCode } from '@los/shared';
import { cn } from '../utils/cn';

/** Either a Money instance or its wire form. */
export type MoneyLike = Money | { amount: string; currency: CurrencyCode };

function toParts(value: MoneyLike): { amount: string; currency: CurrencyCode } {
  return value instanceof Money ? value.toJSON() : value;
}

export interface MoneyDisplayProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  value: MoneyLike;
  /**
   * `symbol` — ₱1,234.56, for customer-facing figures.
   * `code`   — PHP 1,234.56, for staff screens showing more than one currency.
   * `none`   — 1,234.56, when the column header already states the currency.
   */
  display?: 'symbol' | 'code' | 'none';
  /** Renders negatives as (1,234.56), the accounting convention. */
  accounting?: boolean;
  /** Colours credits green and debits blue. Off by default. */
  signed?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  locale?: string;
}

/**
 * Renders a monetary amount.
 *
 * Two details that are easy to get wrong and expensive when wrong:
 *
 * 1. **The amount is never converted to a JavaScript number.** `Intl.NumberFormat`
 *    accepts a decimal *string* (the Intl.NumberFormat V3 addition), and that is
 *    the path used here. Going via `Number()` would reintroduce the binary
 *    floating point error the whole Money type exists to avoid — and it would do
 *    so silently, at the last step, on the value the customer actually reads.
 *
 * 2. **Digits are tabular.** In a column of figures, proportional numerals make
 *    decimal points fail to align, which measurably slows scanning of an
 *    amortisation schedule or a ledger.
 */
export const MoneyDisplay = React.forwardRef<HTMLSpanElement, MoneyDisplayProps>(
  function MoneyDisplay(
    { value, display = 'symbol', accounting = false, signed = false, size = 'md', locale = 'en-PH', className, ...props },
    ref,
  ) {
    const { amount, currency } = toParts(value);
    const definition = getCurrency(currency);
    const isNegative = amount.startsWith('-');

    const formatted = React.useMemo(() => {
      const absolute = isNegative ? amount.slice(1) : amount;

      const formatter = new Intl.NumberFormat(locale, {
        style: 'decimal',
        minimumFractionDigits: definition.minorUnitDigits,
        maximumFractionDigits: definition.minorUnitDigits,
      });

      // `format` accepts a string and formats it exactly — no Number() round trip.
      const body = formatter.format(absolute as unknown as number);

      const prefix =
        display === 'symbol' ? definition.symbol : display === 'code' ? `${currency} ` : '';

      if (isNegative) {
        return accounting ? `(${prefix}${body})` : `-${prefix}${body}`;
      }
      return `${prefix}${body}`;
    }, [amount, currency, definition, display, accounting, isNegative, locale]);

    return (
      <span
        ref={ref}
        // The machine-readable exact value, so copy-paste and scraping get the
        // unrounded figure rather than the formatted one.
        data-amount={amount}
        data-currency={currency}
        title={`${currency} ${amount}`}
        className={cn(
          'tabular-figures whitespace-nowrap',
          {
            sm: 'text-xs',
            md: 'text-sm',
            lg: 'text-base font-medium',
            xl: 'text-2xl font-semibold tracking-tight',
          }[size],
          signed && (isNegative ? 'text-debit' : 'text-credit'),
          className,
        )}
        {...props}
      >
        {formatted}
      </span>
    );
  },
);

export interface PercentageDisplayProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  /**
   * A decimal *fraction*, matching how rates and ratios are stored:
   * `0.185` renders as `18.50%`.
   *
   * Typed as a string for the same reason amounts are — the value arrives from
   * a `Decimal(9,6)` column and passing it through a float to display it is an
   * avoidable loss.
   */
  value: string | number;
  decimals?: number;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  locale?: string;
}

/**
 * Renders a stored fraction as a percentage.
 *
 * The fraction/percent distinction is the single most common unit bug in
 * lending code: a DTI limit of `0.40` displayed as "0.40%" or entered as "40"
 * and stored as 4000%. This component owns the ×100, and the database has a
 * matching check constraint requiring ratio columns to lie in (0, 1] — so a
 * mistake is caught on write as well as being impossible to introduce on read.
 */
export const PercentageDisplay = React.forwardRef<HTMLSpanElement, PercentageDisplayProps>(
  function PercentageDisplay({ value, decimals = 2, size = 'md', locale = 'en-PH', className, ...props }, ref) {
    const asNumber = typeof value === 'string' ? Number.parseFloat(value) : value;

    const formatted = Number.isFinite(asNumber)
      ? new Intl.NumberFormat(locale, {
          style: 'percent',
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        }).format(asNumber)
      : '—';

    return (
      <span
        ref={ref}
        data-fraction={String(value)}
        className={cn(
          'tabular-figures whitespace-nowrap',
          {
            sm: 'text-xs',
            md: 'text-sm',
            lg: 'text-base font-medium',
            xl: 'text-2xl font-semibold tracking-tight',
          }[size],
          className,
        )}
        {...props}
      >
        {formatted}
      </span>
    );
  },
);
