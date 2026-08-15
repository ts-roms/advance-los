/**
 * Currency metadata.
 *
 * `minorUnitDigits` is the number of decimal places the currency actually
 * settles in — 2 for PHP and USD, 0 for JPY, 3 for KWD. It is not a display
 * preference: it determines where rounding legitimately happens, and getting it
 * wrong for a zero-decimal currency means quoting instalments in fractions of a
 * unit that cannot be paid.
 */
export interface CurrencyDefinition {
  readonly code: CurrencyCode;
  readonly numericCode: number;
  readonly name: string;
  readonly symbol: string;
  readonly minorUnitDigits: number;
}

export const SUPPORTED_CURRENCIES = ['PHP', 'USD', 'EUR', 'JPY', 'SGD', 'HKD', 'AUD'] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

const DEFINITIONS: Readonly<Record<CurrencyCode, CurrencyDefinition>> = {
  PHP: { code: 'PHP', numericCode: 608, name: 'Philippine Peso', symbol: '₱', minorUnitDigits: 2 },
  USD: { code: 'USD', numericCode: 840, name: 'US Dollar', symbol: '$', minorUnitDigits: 2 },
  EUR: { code: 'EUR', numericCode: 978, name: 'Euro', symbol: '€', minorUnitDigits: 2 },
  // Zero-decimal currency. Present specifically so that the rounding logic is
  // exercised against a currency where "round to cents" is meaningless.
  JPY: { code: 'JPY', numericCode: 392, name: 'Japanese Yen', symbol: '¥', minorUnitDigits: 0 },
  SGD: { code: 'SGD', numericCode: 702, name: 'Singapore Dollar', symbol: 'S$', minorUnitDigits: 2 },
  HKD: { code: 'HKD', numericCode: 344, name: 'Hong Kong Dollar', symbol: 'HK$', minorUnitDigits: 2 },
  AUD: { code: 'AUD', numericCode: 36, name: 'Australian Dollar', symbol: 'A$', minorUnitDigits: 2 },
};

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && value in DEFINITIONS;
}

export function getCurrency(code: CurrencyCode): CurrencyDefinition {
  const definition = DEFINITIONS[code];
  if (!definition) {
    throw new Error(`Unsupported currency: ${String(code)}`);
  }
  return definition;
}

/**
 * Storage scale used by every monetary column in PostgreSQL.
 *
 * Deliberately greater than any currency's minor unit: daily interest accrual
 * and fee proration produce genuine sub-minor-unit intermediates, and rounding
 * those at every step is itself a source of drift. Values are reduced to the
 * currency's minor unit exactly once, at the point of posting.
 *
 * Must match `@db.Decimal(20, 4)` in the Prisma schema.
 */
export const MONEY_STORAGE_SCALE = 4;
