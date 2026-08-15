-- =============================================================================
-- Integrity guarantees that Prisma's schema language cannot express.
--
-- Everything here enforces an invariant the application also enforces. That
-- duplication is deliberate: application-level checks protect against bugs,
-- database-level checks protect against everything else — a bad migration, an
-- ad-hoc psql session during an incident, a future service written by someone
-- who never read the domain layer, or an attacker who has reached the database
-- but not the application.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Append-only tables
--
-- These tables constitute the audit and decision record. If they can be edited,
-- they are not evidence. The trigger denies UPDATE and DELETE to every role
-- including the application's own, so revising history requires a deliberate,
-- visible schema change rather than a stray `prisma.auditLog.update()`.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION los_reject_mutation()
  RETURNS TRIGGER
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'Table "%" is append-only; % is not permitted.',
    TG_TABLE_NAME, TG_OP
    USING
      ERRCODE = '42501',
      HINT = 'Correct an append-only record by inserting a compensating row, never by editing or removing one.';
END;
$$;

COMMENT ON FUNCTION los_reject_mutation() IS
  'Raises insufficient_privilege on any UPDATE or DELETE. Attached to audit and decision tables to make them append-only at the storage layer.';

-- audit_log: the WHO/WHAT/WHEN/BEFORE/AFTER/WHY record.
CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

-- decision_record: what was decided, on what inputs, under which policy.
CREATE TRIGGER decision_record_append_only
  BEFORE UPDATE OR DELETE ON "decision_record"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

-- credit_assessment: the inputs a decision was computed from. A re-assessment
-- inserts a new row with the next sequenceNumber.
CREATE TRIGGER credit_assessment_append_only
  BEFORE UPDATE OR DELETE ON "credit_assessment"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

-- approval_action: an individual person's act of approving or rejecting.
CREATE TRIGGER approval_action_append_only
  BEFORE UPDATE OR DELETE ON "approval_action"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

-- application_status_history: the lifecycle trail.
CREATE TRIGGER application_status_history_append_only
  BEFORE UPDATE OR DELETE ON "application_status_history"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

-- consent: proof that a customer agreed to a specific version of a specific
-- document. Withdrawal is a new row with isGranted = false.
CREATE TRIGGER consent_append_only
  BEFORE UPDATE OR DELETE ON "consent"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

-- document_version may have its review outcome updated, but a version must
-- never disappear — that is how evidence of an altered payslip would be lost.
CREATE OR REPLACE FUNCTION los_reject_delete()
  RETURNS TRIGGER
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'Rows in "%" cannot be deleted.',
    TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER document_version_no_delete
  BEFORE DELETE ON "document_version"
  FOR EACH ROW EXECUTE FUNCTION los_reject_delete();


-- -----------------------------------------------------------------------------
-- 2. No two active product versions may overlap in time
--
-- Resolving "the product terms in force on 3 March" must yield exactly one row.
-- If two ACTIVE versions of the same product overlap, that query silently
-- becomes non-deterministic and two applications submitted the same afternoon
-- can be priced differently. An application-level check cannot close this race;
-- an exclusion constraint can.
-- -----------------------------------------------------------------------------

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- `tsrange`, not `tstzrange`: Prisma maps DateTime to `timestamp(3) without
-- time zone`, and feeding that to tstzrange forces an implicit cast that depends
-- on the session TimeZone. Such a cast is STABLE rather than IMMUTABLE, and
-- PostgreSQL refuses to build an index on it — correctly, since the index would
-- mean different things to sessions in different time zones.
ALTER TABLE "loan_product_version"
  ADD CONSTRAINT loan_product_version_no_overlapping_active
  EXCLUDE USING gist (
    "productId" WITH =,
    tsrange("effectiveFrom", COALESCE("effectiveTo", 'infinity'::timestamp)) WITH &&
  )
  WHERE (status = 'ACTIVE');


-- -----------------------------------------------------------------------------
-- 3. Domain check constraints
--
-- Each of these encodes a statement that is false in every currency, product and
-- jurisdiction — not a policy threshold. Policy thresholds are configuration and
-- belong in loan_product_version, not in DDL.
-- -----------------------------------------------------------------------------

ALTER TABLE "loan_product_version"
  ADD CONSTRAINT product_version_amount_range_ordered
    CHECK ("minAmount" <= "maxAmount"),
  ADD CONSTRAINT product_version_amounts_non_negative
    CHECK ("minAmount" >= 0),
  ADD CONSTRAINT product_version_term_range_ordered
    CHECK ("minTermMonths" <= "maxTermMonths"),
  ADD CONSTRAINT product_version_term_positive
    CHECK ("minTermMonths" > 0),
  ADD CONSTRAINT product_version_rate_non_negative
    CHECK ("baseAnnualRate" >= 0),
  -- Ratios are stored as fractions, so 1.0 is 100%. A DTI limit above 100% is a
  -- data-entry error (someone typed 40 meaning 40%), and catching it here stops
  -- it from silently approving every application.
  ADD CONSTRAINT product_version_dti_is_fraction
    CHECK ("maxDebtToIncomeRatio" > 0 AND "maxDebtToIncomeRatio" <= 1),
  ADD CONSTRAINT product_version_ltv_is_fraction
    CHECK ("maxLoanToValueRatio" IS NULL OR ("maxLoanToValueRatio" > 0 AND "maxLoanToValueRatio" <= 1)),
  ADD CONSTRAINT product_version_effective_range_ordered
    CHECK ("effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom");

ALTER TABLE "loan_application"
  ADD CONSTRAINT application_requested_amount_positive
    CHECK ("requestedAmount" > 0),
  ADD CONSTRAINT application_requested_term_positive
    CHECK ("requestedTermMonths" > 0),
  ADD CONSTRAINT application_approved_amount_non_negative
    CHECK ("approvedAmount" IS NULL OR "approvedAmount" >= 0);

ALTER TABLE "income_source"
  ADD CONSTRAINT income_gross_non_negative
    CHECK ("grossAmount" >= 0),
  ADD CONSTRAINT income_deductions_non_negative
    CHECK ("deductionsAmount" >= 0),
  -- Deductions exceeding gross would produce negative recognised income and
  -- silently inflate affordability.
  ADD CONSTRAINT income_deductions_not_exceeding_gross
    CHECK ("deductionsAmount" <= "grossAmount");

ALTER TABLE "liability"
  ADD CONSTRAINT liability_balance_non_negative
    CHECK ("outstandingBalance" >= 0),
  ADD CONSTRAINT liability_payment_non_negative
    CHECK ("monthlyPayment" >= 0);

ALTER TABLE "collateral"
  ADD CONSTRAINT collateral_declared_value_non_negative
    CHECK ("declaredValue" >= 0),
  ADD CONSTRAINT collateral_appraised_value_non_negative
    CHECK ("appraisedValue" IS NULL OR "appraisedValue" >= 0),
  ADD CONSTRAINT collateral_accepted_value_non_negative
    CHECK ("acceptedValue" IS NULL OR "acceptedValue" >= 0);

ALTER TABLE "product_fee"
  ADD CONSTRAINT product_fee_amount_non_negative
    CHECK ("amount" IS NULL OR "amount" >= 0),
  ADD CONSTRAINT product_fee_rate_non_negative
    CHECK ("rate" IS NULL OR "rate" >= 0),
  ADD CONSTRAINT product_fee_bounds_ordered
    CHECK ("minAmount" IS NULL OR "maxAmount" IS NULL OR "minAmount" <= "maxAmount");

ALTER TABLE "approval_matrix"
  ADD CONSTRAINT approval_matrix_amount_range_ordered
    CHECK ("maxAmount" IS NULL OR "minAmount" <= "maxAmount"),
  ADD CONSTRAINT approval_matrix_required_approvals_positive
    CHECK ("requiredApprovals" >= 1),
  ADD CONSTRAINT approval_matrix_step_positive
    CHECK ("stepNumber" >= 1);

-- A staff user authenticates by SSO or by local password, never by neither.
-- An account with no credential at all is a provisioning bug that would
-- otherwise surface as a confusing login failure weeks later.
ALTER TABLE "staff_user"
  ADD CONSTRAINT staff_user_has_a_credential
    CHECK (
      "status" = 'INVITED'
      OR "oidcSubject" IS NOT NULL
      OR "passwordHash" IS NOT NULL
    );


-- -----------------------------------------------------------------------------
-- 4. Partial unique indexes
--
-- Prisma's @@unique cannot express "unique among rows matching a predicate".
-- -----------------------------------------------------------------------------

-- At most one primary address of a given type per customer, ignoring
-- soft-deleted rows.
CREATE UNIQUE INDEX customer_address_one_primary_per_type
  ON "customer_address" ("customerId", "type")
  WHERE "isPrimary" = true AND "deletedAt" IS NULL;

-- At most one primary bank account per customer.
CREATE UNIQUE INDEX bank_account_one_primary
  ON "bank_account" ("customerId")
  WHERE "isPrimary" = true AND "deletedAt" IS NULL;

-- Exactly one current valuation per collateral. Two "current" appraisals means
-- the LTV in a credit decision depends on row order.
CREATE UNIQUE INDEX collateral_valuation_one_current
  ON "collateral_valuation" ("collateralId")
  WHERE "isCurrent" = true;

-- A customer may hold only one open KYC case at a time; concurrent cases would
-- race to set the denormalised customer.kycStatus.
CREATE UNIQUE INDEX kyc_case_one_open_per_customer
  ON "kyc_case" ("customerId")
  WHERE "status" IN ('IN_PROGRESS', 'PENDING_REVIEW');

-- An object-storage key must map to exactly one document row.
CREATE UNIQUE INDEX document_unique_storage_object
  ON "document" ("storageBucket", "storageKey");


-- -----------------------------------------------------------------------------
-- 5. Operational indexes for queue-style reads
--
-- Partial indexes keep these small: the outbox relay and the notification sender
-- only ever look at unfinished work, and indexing millions of already-published
-- rows to find the few hundred pending ones is wasted I/O.
-- -----------------------------------------------------------------------------

CREATE INDEX outbox_event_pending_dispatch
  ON "outbox_event" ("nextAttemptAt", "occurredAt")
  WHERE "status" IN ('PENDING', 'FAILED');

CREATE INDEX notification_pending_dispatch
  ON "notification" ("scheduledFor")
  WHERE "status" IN ('QUEUED', 'FAILED');

-- The staff work queues: applications awaiting a human.
CREATE INDEX loan_application_open_queue
  ON "loan_application" ("status", "submittedAt")
  WHERE "status" IN (
    'SUBMITTED', 'KYC_REVIEW', 'DOCUMENT_REVIEW',
    'CREDIT_ASSESSMENT', 'MANUAL_REVIEW', 'PENDING_APPROVAL'
  );

CREATE INDEX approval_request_pending_queue
  ON "approval_request" ("requiredRoleCode", "dueAt")
  WHERE "status" = 'PENDING';

-- Expired-session cleanup and active-session listing.
CREATE INDEX staff_session_active
  ON "staff_session" ("staffId", "expiresAt")
  WHERE "revokedAt" IS NULL;

CREATE INDEX customer_session_active
  ON "customer_session" ("customerId", "expiresAt")
  WHERE "revokedAt" IS NULL;
