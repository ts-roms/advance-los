# ADR-0005: Audit and decision tables are append-only in the database

**Status:** Accepted
**Date:** 2026-08-15

## Context

"Append-only" is usually implemented as a convention: the repository class
exposes `create` but not `update`, and everyone agrees not to write raw SQL.

The convention holds until it doesn't. A data-fix script during an incident, a
new service written by someone who never read the repository, an ORM `upsert`
that silently updates, a background job "cleaning up" old rows — any of these
quietly rewrites the record that the institution would rely on in a dispute. And
by construction, nothing is left to show that it happened.

An audit trail that can be edited is not evidence.

## Decision

Enforce append-only **in PostgreSQL**, with a trigger that rejects `UPDATE` and
`DELETE` regardless of who is asking:

```sql
CREATE OR REPLACE FUNCTION los_reject_mutation()
  RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table "%" is append-only; % is not permitted.',
    TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501',
      HINT = 'Correct an append-only record by inserting a compensating row, never by editing or removing one.';
END;
$$;
```

Attached to:

| Table                         | Why it must not change                                  |
| ----------------------------- | ------------------------------------------------------- |
| `audit_log`                   | The WHO/WHAT/WHEN/WHERE/BEFORE/AFTER/WHY record          |
| `decision_record`             | What was decided, on what inputs, under which policy     |
| `credit_assessment`           | The computed basis a decision rests on                   |
| `approval_action`             | An individual person's act of approving                  |
| `application_status_history`  | The lifecycle trail                                      |
| `consent`                     | Proof a customer agreed to specific wording              |

`document_version` gets a delete-only guard: a version's review outcome may
change, but a version must never disappear — that is how evidence of an altered
payslip would be lost.

Corrections are made by inserting a compensating row. A changed mind is a new
`DecisionRecord`, not an edited one. A withdrawn consent is a new row with
`isGranted = false`, which is why `Consent` deliberately has no mutable
`withdrawnAt` column.

## Verification

This was tested against a live database rather than assumed:

```
INSERT 0 1
ERROR:  Table "audit_log" is append-only; UPDATE is not permitted.
ERROR:  Table "audit_log" is append-only; DELETE is not permitted.
```

## Consequences

Application code cannot repair a bad audit row, and neither can an operator with
a psql session. That is the guarantee being bought.

It has a practical edge: a test that writes to one of these tables cannot clean
up after itself. Integration tests therefore run against a per-test transaction
that is rolled back, or against a database that is dropped and recreated —
never against a shared database cleaned with `DELETE`.

Redaction obligations (a lawful erasure request) are handled by encrypting
personal data with a per-subject key and destroying the key, rather than by
deleting audit rows. The record that an event occurred survives; the personal
data inside it does not.
