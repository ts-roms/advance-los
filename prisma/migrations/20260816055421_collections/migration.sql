-- CreateEnum
CREATE TYPE "collection_case_status" AS ENUM ('OPEN', 'PROMISED', 'CURED', 'LEGAL', 'WRITTEN_OFF');

-- CreateEnum
CREATE TYPE "collection_activity_type" AS ENUM ('CALL', 'SMS', 'EMAIL', 'LETTER', 'FIELD_VISIT', 'PROMISE_TO_PAY', 'PROMISE_BROKEN', 'PAYMENT_RECEIVED', 'NOTE', 'ESCALATION');

-- CreateEnum
CREATE TYPE "contact_outcome" AS ENUM ('REACHED', 'NO_ANSWER', 'WRONG_NUMBER', 'REFUSED_TO_PAY', 'DISPUTED', 'THIRD_PARTY', 'NOT_APPLICABLE');

-- CreateTable
CREATE TABLE "collection_case" (
    "id" TEXT NOT NULL,
    "caseNumber" TEXT NOT NULL,
    "loanAccountId" TEXT NOT NULL,
    "status" "collection_case_status" NOT NULL DEFAULT 'OPEN',
    "openedAtDaysPastDue" INTEGER NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amountOverdueAtOpen" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "assignedToStaffId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "promisedAmount" DECIMAL(20,4),
    "promisedDate" DATE,
    "closedAt" TIMESTAMP(3),
    "closedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_activity" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "type" "collection_activity_type" NOT NULL,
    "outcome" "contact_outcome" NOT NULL DEFAULT 'NOT_APPLICABLE',
    "note" TEXT,
    "promisedAmount" DECIMAL(20,4),
    "promisedDate" DATE,
    "contactedPerson" TEXT,
    "contactedNumber" TEXT,
    "performedByStaffId" TEXT,
    "performedBySystem" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "correlationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "collection_case_caseNumber_key" ON "collection_case"("caseNumber");

-- CreateIndex
CREATE INDEX "collection_case_status_assignedToStaffId_idx" ON "collection_case"("status", "assignedToStaffId");

-- CreateIndex
CREATE INDEX "collection_case_loanAccountId_status_idx" ON "collection_case"("loanAccountId", "status");

-- CreateIndex
CREATE INDEX "collection_case_promisedDate_idx" ON "collection_case"("promisedDate");

-- CreateIndex
CREATE INDEX "collection_activity_caseId_occurredAt_idx" ON "collection_activity"("caseId", "occurredAt");

-- CreateIndex
CREATE INDEX "collection_activity_type_occurredAt_idx" ON "collection_activity"("type", "occurredAt");

-- AddForeignKey
ALTER TABLE "collection_case" ADD CONSTRAINT "collection_case_loanAccountId_fkey" FOREIGN KEY ("loanAccountId") REFERENCES "loan_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_activity" ADD CONSTRAINT "collection_activity_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "collection_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One open case per loan.
--
-- Two open cases for the same loan would split one episode's history across two
-- records and make "who is working this?" ambiguous. A partial index rather
-- than a plain unique: a loan may have many *closed* cases, one per past
-- episode, and that history is the point.
CREATE UNIQUE INDEX "collection_case_one_open_per_loan"
  ON "collection_case" ("loanAccountId")
  WHERE "status" IN ('OPEN', 'PROMISED');

-- A promise must be complete or absent.
ALTER TABLE "collection_case"
  ADD CONSTRAINT "collection_case_promise_is_complete"
    CHECK (("promisedAmount" IS NULL) = ("promisedDate" IS NULL)),
  ADD CONSTRAINT "collection_case_promise_is_positive"
    CHECK ("promisedAmount" IS NULL OR "promisedAmount" > 0),
  -- A closed case says why. "CURED" with no reason is a row that answers the
  -- next reviewer's first question with silence.
  ADD CONSTRAINT "collection_case_closure_is_explained"
    CHECK (("closedAt" IS NULL) = ("closedReason" IS NULL));

ALTER TABLE "collection_activity"
  ADD CONSTRAINT "collection_activity_promise_is_complete"
    CHECK (("promisedAmount" IS NULL) = ("promisedDate" IS NULL)),
  -- A promise-to-pay without the promise is not a promise.
  ADD CONSTRAINT "collection_activity_ptp_has_terms"
    CHECK ("type" <> 'PROMISE_TO_PAY' OR "promisedAmount" IS NOT NULL);

-- The activity log is evidence, and evidence that can be edited proves nothing.
-- Read in disputes and in regulatory review: what was said, when, by whom.
CREATE TRIGGER collection_activity_no_update
  BEFORE UPDATE ON "collection_activity"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

CREATE TRIGGER collection_activity_no_delete
  BEFORE DELETE ON "collection_activity"
  FOR EACH ROW EXECUTE FUNCTION los_reject_mutation();

CREATE SEQUENCE IF NOT EXISTS collection_case_number_seq AS bigint START WITH 1 INCREMENT BY 1 NO CYCLE;
COMMENT ON SEQUENCE collection_case_number_seq IS 'Feeds the NNNNNN part of COL-YYYY-NNNNNN.';
