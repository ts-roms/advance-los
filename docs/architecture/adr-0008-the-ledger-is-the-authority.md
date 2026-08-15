# ADR-0008: The ledger is the authority; balances are derived

**Status:** Accepted
**Date:** 2026-08-16

## Context

Every loan system has to answer "what does this borrower owe?". There are two
ways to build that answer, and the choice is not reversible once money is in the
system.

The common one is a balance column updated on each event: disburse, add 60,000;
receive a payment, subtract it. It is obvious, it is fast, and it is what most
systems do first.

It also has no way to be wrong *visibly*. If one update is missed — a crash
between two writes, a retry that applied twice, a job that ran on stale data —
the balance is simply a different number than it should be. Nothing in the row
says so. The discrepancy is discovered when a borrower disputes a statement, and
by then there is no record of what the balance passed through to get there.

The second way is a ledger: every movement of value is an immutable row, and the
balance is the sum of those rows. It is more work, and the balance is no longer
a single column read.

## Decision

**Every movement of value on a loan is a row in `ledger_entry`, and the balance
is derived from those rows.**

Four things follow, and each is load-bearing:

### The ledger is append-only, enforced by the database

The same trigger as [ADR-0005](adr-0005-immutability-and-audit.md). A mistake is
corrected by posting a `REVERSAL` that names the entry it reverses, so the error
and its correction are both visible. A `REVERSAL` with no target is rejected by
a check constraint — an unattributed reversal is an unexplained movement of
money.

### Direction is explicit, never a negative amount

`DEBIT` increases what the borrower owes, `CREDIT` reduces it, from the loan's
perspective. Amounts are always positive magnitudes, and the database enforces
it.

Relying on a sign means every query that forgets the convention silently
produces a nonsense total, and one that gets it backwards produces a plausible
one. Naming the direction makes the mistake impossible to make quietly.

### Cached balances exist, but are not consulted for decisions

`loan_account` carries `principalBalance`, `interestBalance` and the rest, for
listing loans without replaying a ledger per row. They are a cache, and the code
treats them as one: **payment posting replays the ledger** rather than reading
these columns, because posting money against a stale number is exactly how
balances drift.

`balancesAsOfEntryId` records the entry the cache was computed through, so a
reconciliation run can replay from the ledger and compare. A mismatch becomes a
detectable defect instead of a silently wrong number.

### A payment can only settle a debt the ledger carries

This one was discovered rather than designed. The first repayment posted against
a live loan failed:

```
new row for relation "loan_account" violates check constraint
"loan_account_balances_non_negative"
```

The schedule said period 1 owed 900.00 of interest, so the payment settled it —
but the ledger had only ever seen a disbursement. Interest had never been
accrued, so paying it drove `interestBalance` to −900.00.

The constraint was right and the code was wrong. The schedule is the *contract*:
what each period will owe. The ledger is the *account*: what it owes now. They
are different questions, and a payment answers the second one.

So posting raises the charge before settling it. Paying period 1's interest
writes two entries:

```
2 | INTEREST_ACCRUAL  | DEBIT  | 900.00 | 60900.00 | Period 1 raised on settlement
3 | INTEREST_PAYMENT  | CREDIT | 900.00 | 60000.00 | OR-2026-000004 — period 1
```

Both the payment path and the nightly accrual run are guarded by what has
already been raised against that period, so they agree rather than double-count.

## Allocation order

Money is applied **oldest period first**, and the waterfall — penalty, then
interest, then principal — runs *within* each period before moving to the next.
Account-level fees come off the top, ahead of any period, since they belong to
no period and would otherwise compound behind an arrear.

The alternative, sweeping all interest across every period before any principal,
leaves every period partially unpaid. Nothing ever settles, and delinquency
ageing has no oldest-unpaid period to measure from.

The order is a named, exported constant with tests against it. An implicit order
buried in a payment handler is impossible to audit and easy to change by
accident — and the borrower is the one who pays for that accident.

## Verification

Driven end to end against PostgreSQL on a 60,000.00 PHP loan over 12 months:

| Check                                             | Result                                  |
| ------------------------------------------------- | --------------------------------------- |
| Schedule principal sums to the loan               | exactly `60000.0000`, closing at `0.0000` |
| A 1,000.00 payment                                | 900.00 interest, 100.00 principal       |
| A second payment                                  | closed period 1, spilled into period 2, did not re-accrue period 1 |
| A 60,000.00 settlement against 59,009.59 due      | applied 59,009.59, held 990.41 unapplied |
| Final ledger balance                              | `0.0000`                                |
| `totalPaid` vs the contract's `totalRepayable`    | equal to the centavo                    |
| `UPDATE` / `DELETE` on `ledger_entry`             | rejected by trigger                     |

## Consequences

Reading a balance costs more than reading a column, which is why the cache
exists. Statement rendering is cheap regardless, because each entry stores the
running `balanceAfter`.

Posting a payment writes several rows where a naive design writes one. That is
the price of being able to answer "why is this number what it is" three years
later, in front of someone who disagrees with it.

An early settlement currently pays the full scheduled interest. For an
add-on-interest product that matches the contract's `totalRepayable`, but a
pre-termination rebate is a real product rule in several markets and is **not**
implemented. It belongs in the product configuration rather than in posting, and
it is called out here so it is not mistaken for an oversight.
