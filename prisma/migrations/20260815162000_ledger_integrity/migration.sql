-- =============================================================================
-- Ledger and servicing integrity
--
-- The financial guarantees, enforced where application code cannot bypass them.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The ledger is append-only
--
-- A ledger whose rows can be edited is not a ledger. A mistake is corrected by
-- posting a REVERSAL that points at the entry it reverses, so both the error and
-- its correction remain visible — which is exactly what an `UPDATE` destroys.
--
-- The same guard already protects audit_log, decision_record and the rest; this
-- extends it to money.
-- -----------------------------------------------------------------------------

CREATE TRIGGER ledger_entry_append_only
  BEFORE UPDATE OR DELETE ON "ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

-- Contract signatures are evidence that a person agreed to specific text.
CREATE TRIGGER contract_signature_append_only
  BEFORE UPDATE OR DELETE ON "contract_signature"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();


-- -----------------------------------------------------------------------------
-- 2. Money is non-negative and internally consistent
--
-- These encode facts true of every currency and product, not policy thresholds.
-- -----------------------------------------------------------------------------

ALTER TABLE "ledger_entry"
  -- Direction carries the sign, so the amount itself is always a magnitude. A
  -- negative CREDIT would mean the opposite of what every query assumes.
  ADD CONSTRAINT ledger_entry_amount_positive
    CHECK ("amount" > 0),
  ADD CONSTRAINT ledger_entry_direction_valid
    CHECK ("direction" IN ('DEBIT', 'CREDIT')),
  ADD CONSTRAINT ledger_entry_sequence_positive
    CHECK ("sequenceNumber" > 0),
  -- A reversal must name what it reverses; an unattributed reversal is an
  -- unexplained movement of money.
  ADD CONSTRAINT ledger_entry_reversal_has_target
    CHECK ("type" <> 'REVERSAL' OR "reversesEntryId" IS NOT NULL);

ALTER TABLE "disbursement"
  ADD CONSTRAINT disbursement_amounts_non_negative
    CHECK ("grossAmount" >= 0 AND "deductions" >= 0 AND "netAmount" >= 0),
  -- The borrower cannot receive more than was released.
  ADD CONSTRAINT disbursement_net_is_gross_less_deductions
    CHECK ("netAmount" = "grossAmount" - "deductions"),
  ADD CONSTRAINT disbursement_tranche_positive
    CHECK ("trancheNumber" >= 1);

ALTER TABLE "loan_account"
  ADD CONSTRAINT loan_account_principal_positive
    CHECK ("principal" > 0),
  ADD CONSTRAINT loan_account_term_positive
    CHECK ("termMonths" > 0),
  ADD CONSTRAINT loan_account_balances_non_negative
    CHECK (
      "principalBalance" >= 0 AND "interestBalance" >= 0
      AND "feeBalance" >= 0 AND "penaltyBalance" >= 0 AND "totalPaid" >= 0
    ),
  ADD CONSTRAINT loan_account_dpd_non_negative
    CHECK ("daysPastDue" >= 0);

ALTER TABLE "schedule_entry"
  ADD CONSTRAINT schedule_entry_period_positive
    CHECK ("periodNumber" > 0),
  ADD CONSTRAINT schedule_entry_amounts_non_negative
    CHECK ("instalment" >= 0 AND "principal" >= 0 AND "interest" >= 0),
  -- The instalment is exactly its parts. A row where they disagree means the
  -- schedule was built wrong, and it must not reach a borrower.
  ADD CONSTRAINT schedule_entry_instalment_is_sum
    CHECK ("instalment" = "principal" + "interest"),
  -- Repaying principal reduces the balance by exactly that amount.
  ADD CONSTRAINT schedule_entry_balance_reduces_by_principal
    CHECK ("closingBalance" = "openingBalance" - "principal"),
  -- Cannot repay more than was owed.
  ADD CONSTRAINT schedule_entry_paid_within_due
    CHECK ("principalPaid" <= "principal" AND "interestPaid" <= "interest");

ALTER TABLE "contract"
  ADD CONSTRAINT contract_principal_positive
    CHECK ("principal" > 0),
  ADD CONSTRAINT contract_total_is_principal_plus_interest
    CHECK ("totalRepayable" = "principal" + "totalInterest");


-- -----------------------------------------------------------------------------
-- 3. Operational indexes
-- -----------------------------------------------------------------------------

-- The arrears queue: active loans that are behind.
CREATE INDEX loan_account_delinquent
  ON "loan_account" ("daysPastDue" DESC, "status")
  WHERE "status" = 'ACTIVE' AND "daysPastDue" > 0;

-- Instalments falling due, for the reminder and accrual jobs.
CREATE INDEX schedule_entry_due_unsettled
  ON "schedule_entry" ("dueDate")
  WHERE "isSettled" = false;

-- Disbursements awaiting release or confirmation.
CREATE INDEX disbursement_open
  ON "disbursement" ("requestedAt")
  WHERE "status" IN ('PENDING', 'IN_TRANSIT');
