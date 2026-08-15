# ADR-0004: Applications pin an immutable product version

**Status:** Accepted
**Date:** 2026-08-15

## Context

The brief calls for five products that must not require code changes for
ordinary policy changes. Product configuration therefore lives in the database.

That creates a problem the obvious design does not solve. If a `LoanApplication`
references a mutable `LoanProduct` row, then Credit Policy raising the minimum
score on Tuesday retroactively changes the basis on which Monday's applications
were assessed. Re-running an assessment produces a different answer. A regulator
asking "what rule did you apply to this file in March?" gets an answer derived
from today's configuration, which is to say the wrong one.

## Decision

Split identity from terms:

- **`LoanProduct`** — stable identity. "Salary Loan" is one thing forever.
- **`LoanProductVersion`** — the terms in force over a date range: amount and
  tenure bounds, interest method and rate, fees, eligibility thresholds,
  eligibility rule expressions, required documents.

`LoanApplication.productVersionId` points at a specific version, pinned at
creation and **never repointed**. Booked loans, offer letters and decision
records all resolve their terms through that pin.

`DecisionRecord` additionally stores `policyVersionId`, `engineVersion`, the
complete `rulesEvaluated` trace, and the `inputSnapshot` the rules ran against —
so a decision is reproducible from data alone, without reconstructing what the
configuration probably looked like.

## Integrity

Resolving "the terms in force on date X" must return exactly one row. Two
overlapping `ACTIVE` versions would make that query silently non-deterministic,
and two applications submitted the same afternoon could be priced differently.

An application-level check cannot close this race. A PostgreSQL exclusion
constraint can:

```sql
ALTER TABLE loan_product_version
  ADD CONSTRAINT loan_product_version_no_overlapping_active
  EXCLUDE USING gist (
    "productId" WITH =,
    tsrange("effectiveFrom", COALESCE("effectiveTo", 'infinity'::timestamp)) WITH &&
  )
  WHERE (status = 'ACTIVE');
```

Verified against a live database: the second overlapping insert is rejected.

## Consequences

Editing a live product is not possible, by design. Changing terms means creating
a new version, having it approved, and giving it an effective date — which is
what a change of lending policy actually is, and it now carries an approval trail
automatically.

The cost is more rows and a resolution step on every read. Both are cheap. The
alternative — an audit finding that the institution cannot demonstrate which
terms applied to a booked loan — is not.
