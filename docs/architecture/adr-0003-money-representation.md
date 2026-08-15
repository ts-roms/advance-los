# ADR-0003: Money is `Decimal(20,4)` plus an explicit currency

**Status:** Accepted
**Date:** 2026-08-15

## Context

JavaScript's `number` is an IEEE-754 double. `0.1 + 0.2 === 0.30000000000000004`.
Applied to an amortisation schedule over 360 monthly instalments, representation
error accumulates into a balance that does not reach zero, a final instalment
that disagrees with the contract, and a general ledger that does not balance.

## Decision

**In PostgreSQL:** every monetary column is `Decimal(20, 4)` — exact, not
binary — paired with an ISO-4217 `currency` column on the owning aggregate. An
amount without its currency is meaningless, so the two always travel together.

Four decimal places rather than two: daily interest accrual and fee proration
produce genuine sub-centavo intermediates. Rounding those to two places at every
intermediate step is itself a source of drift. Values are rounded to the
currency's minor unit exactly once, at the point of posting.

**In TypeScript:** a `Money` value object over `Decimal.js`, carrying its
currency, refusing arithmetic between mismatched currencies, and requiring an
explicit `RoundingMode` wherever precision is reduced.

**Rates and ratios:** `Decimal(9, 6)` as decimal fractions. `0.180000` is 18%
p.a.; `0.400000` is a 40% DTI limit. Six places keeps monthly and daily
derivations exact.

## Enforcement

Convention is not enough — this is enforced in three places:

1. **Lint.** In `domain/` and `application/` folders, `parseFloat` and
   `Math.round` are banned. `Math.round` applies half-up to a binary float;
   financial rounding must be explicit about its mode.
2. **Database check constraints.** Ratio columns are constrained to `(0, 1]`, so
   a DTI limit entered as `40` (meaning 40%) is rejected at write time rather
   than silently approving every application. This was verified against a live
   database, not assumed.
3. **Deterministic tests.** Interest, amortisation, DTI, LTV and payment
   allocation carry golden-value tests including the edge cases — final
   instalment reconciliation, zero-interest products, and rounding remainder
   distribution.

## Consequences

`Money` is more verbose than `number`. Every construction states its currency and
every reduction in precision states its rounding mode.

That verbosity is the point: it moves rounding from an accident to a decision,
and each such decision is visible in review. In a system where a systematic
one-centavo error across a hundred thousand loans is a reportable reconciliation
break, that is the correct trade.
