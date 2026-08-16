import { Money } from '@los/shared';
import { LedgerEntryType, type LedgerLine } from '../domain/ledger';

/** The fields of a persisted ledger entry that the balance calculation needs. */
export interface PersistedLedgerEntry {
  id: string;
  type: string;
  direction: string;
  amount: unknown;
  reversesEntryId: string | null;
}

/**
 * Turns persisted entries into the lines `deriveBalances` works on.
 *
 * The one job that cannot be done a row at a time: a REVERSAL only counts once
 * it is known *what* it reverses, and that lives on another row. Resolving it
 * here — over the full set the caller already loaded — is why this is a
 * function rather than an inline `.map` repeated at four call sites, each of
 * which would have to remember.
 *
 * A reversal whose target is outside the set resolves to null and is skipped by
 * `deriveBalances`, which is the safe direction to fail: a balance missing one
 * correction is visibly wrong, while one counting a correction backwards looks
 * plausible.
 */
export function toLedgerLines(
  entries: readonly PersistedLedgerEntry[],
  currency: 'PHP',
): LedgerLine[] {
  const typeById = new Map(entries.map((entry) => [entry.id, entry.type as LedgerEntryType]));

  return entries.map((entry) => ({
    type: entry.type as LedgerEntryType,
    direction: entry.direction as 'DEBIT' | 'CREDIT',
    amount: Money.of(String(entry.amount), currency),
    reverses: entry.reversesEntryId ? (typeById.get(entry.reversesEntryId) ?? null) : null,
  }));
}
