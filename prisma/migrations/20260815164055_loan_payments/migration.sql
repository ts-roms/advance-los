-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('CASH', 'BANK_TRANSFER', 'INSTAPAY', 'PESONET', 'CHEQUE', 'SALARY_DEDUCTION', 'AUTO_DEBIT', 'OVER_THE_COUNTER');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('POSTED', 'REVERSED');

-- CreateTable
CREATE TABLE "payment" (
    "id" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL,
    "loanAccountId" TEXT NOT NULL,
    "status" "payment_status" NOT NULL DEFAULT 'POSTED',
    "method" "payment_method" NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "appliedAmount" DECIMAL(20,4) NOT NULL,
    "unappliedAmount" DECIMAL(20,4) NOT NULL,
    "receivedAt" DATE NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "externalReference" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "reversalReason" TEXT,
    "reversedByStaffId" TEXT,
    "postedByStaffId" TEXT,
    "correlationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_receiptNumber_key" ON "payment"("receiptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "payment_idempotencyKey_key" ON "payment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "payment_loanAccountId_receivedAt_idx" ON "payment"("loanAccountId", "receivedAt");

-- CreateIndex
CREATE INDEX "payment_status_receivedAt_idx" ON "payment"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "payment_externalReference_idx" ON "payment"("externalReference");

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_loanAccountId_fkey" FOREIGN KEY ("loanAccountId") REFERENCES "loan_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity: what a payment row is allowed to say.
--
-- These are the invariants the posting code maintains. Encoded here as well
-- because application code is one deploy away from changing and a database
-- constraint is not — and because a payment whose parts do not sum to its whole
-- is a discrepancy no reconciliation run can resolve after the fact.
ALTER TABLE "payment"
  ADD CONSTRAINT "payment_amount_positive"
    CHECK ("amount" > 0),
  ADD CONSTRAINT "payment_parts_non_negative"
    CHECK ("appliedAmount" >= 0 AND "unappliedAmount" >= 0),
  ADD CONSTRAINT "payment_parts_sum_to_amount"
    CHECK ("appliedAmount" + "unappliedAmount" = "amount"),
  -- A reversal without a reason is an unexplained movement of money, and a
  -- reason without a reversal is a row that lies about its own status.
  ADD CONSTRAINT "payment_reversal_is_complete"
    CHECK (
      ("status" = 'REVERSED') = ("reversedAt" IS NOT NULL)
      AND ("reversedAt" IS NULL OR "reversalReason" IS NOT NULL)
    );

-- Reference series.
--
-- Contracts, loans and receipts each get their own sequence rather than sharing
-- the application series. Sharing produced correct-but-confusing numbers —
-- APP-2026-000007 issuing CON-2026-000010 — which invites someone to "fix" the
-- gap by deriving a number from a count, and a derived reference collides.
CREATE SEQUENCE IF NOT EXISTS contract_number_seq AS bigint START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS loan_number_seq AS bigint START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS receipt_number_seq AS bigint START WITH 1 INCREMENT BY 1 NO CYCLE;

COMMENT ON SEQUENCE contract_number_seq IS 'Feeds the NNNNNN part of CON-YYYY-NNNNNN.';
COMMENT ON SEQUENCE loan_number_seq IS 'Feeds the NNNNNN part of LN-YYYY-NNNNNN.';
COMMENT ON SEQUENCE receipt_number_seq IS 'Feeds the NNNNNN part of OR-YYYY-NNNNNN.';

-- Start each series past what the shared sequence already issued, so numbers
-- already printed on a contract are never re-issued to a different one.
SELECT setval('contract_number_seq', GREATEST((SELECT count(*) FROM "contract"), 1) + 100, true);
SELECT setval('loan_number_seq', GREATEST((SELECT count(*) FROM "loan_account"), 1) + 100, true);
