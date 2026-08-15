-- CreateEnum
CREATE TYPE "contract_status" AS ENUM ('DRAFT', 'PENDING_SIGNATURE', 'SIGNED', 'VOIDED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "signature_method" AS ENUM ('ELECTRONIC_ACCEPTANCE', 'DRAWN_SIGNATURE', 'WET_SIGNATURE_SCANNED', 'EXTERNAL_PROVIDER');

-- CreateEnum
CREATE TYPE "disbursement_status" AS ENUM ('PENDING', 'IN_TRANSIT', 'SETTLED', 'FAILED', 'RETURNED');

-- CreateEnum
CREATE TYPE "disbursement_method" AS ENUM ('BANK_TRANSFER', 'INSTAPAY', 'PESONET', 'CHEQUE', 'CASH', 'DEALER_PAYMENT');

-- CreateEnum
CREATE TYPE "loan_account_status" AS ENUM ('PENDING_DISBURSEMENT', 'ACTIVE', 'CLOSED', 'SETTLED', 'WRITTEN_OFF', 'RESTRUCTURED');

-- CreateEnum
CREATE TYPE "ledger_entry_type" AS ENUM ('DISBURSEMENT', 'PRINCIPAL_PAYMENT', 'INTEREST_PAYMENT', 'FEE_CHARGE', 'FEE_PAYMENT', 'PENALTY_CHARGE', 'PENALTY_PAYMENT', 'PENALTY_WAIVER', 'INTEREST_ACCRUAL', 'WRITE_OFF', 'REVERSAL', 'ADJUSTMENT');

-- DropIndex
DROP INDEX "document_unique_storage_object";

-- CreateTable
CREATE TABLE "contract" (
    "id" TEXT NOT NULL,
    "contractNumber" TEXT NOT NULL,
    "status" "contract_status" NOT NULL DEFAULT 'DRAFT',
    "applicationId" TEXT NOT NULL,
    "principal" DECIMAL(20,4) NOT NULL,
    "annualRate" DECIMAL(9,6) NOT NULL,
    "termMonths" INTEGER NOT NULL,
    "instalment" DECIMAL(20,4) NOT NULL,
    "totalInterest" DECIMAL(20,4) NOT NULL,
    "totalRepayable" DECIMAL(20,4) NOT NULL,
    "effectiveAnnualRate" DECIMAL(9,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "documentHash" TEXT,
    "documentId" TEXT,
    "issuedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "signedAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_signature" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "partyRole" TEXT NOT NULL,
    "method" "signature_method" NOT NULL,
    "signatoryName" TEXT NOT NULL,
    "documentHash" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "providerReference" TEXT,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_signature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disbursement" (
    "id" TEXT NOT NULL,
    "status" "disbursement_status" NOT NULL DEFAULT 'PENDING',
    "method" "disbursement_method" NOT NULL,
    "loanAccountId" TEXT NOT NULL,
    "trancheNumber" INTEGER NOT NULL DEFAULT 1,
    "grossAmount" DECIMAL(20,4) NOT NULL,
    "deductions" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "netAmount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "beneficiaryName" TEXT NOT NULL,
    "beneficiaryBank" TEXT,
    "beneficiaryAccountCiphertext" TEXT,
    "encryptionKeyVersion" INTEGER,
    "beneficiaryAccountLast4" CHAR(4),
    "provider" TEXT,
    "providerReference" TEXT,
    "providerResponse" JSONB,
    "failureReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "preparedByStaffId" TEXT,
    "releasedByStaffId" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "disbursement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_account" (
    "id" TEXT NOT NULL,
    "loanNumber" TEXT NOT NULL,
    "status" "loan_account_status" NOT NULL DEFAULT 'PENDING_DISBURSEMENT',
    "contractId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "branchId" TEXT,
    "principal" DECIMAL(20,4) NOT NULL,
    "annualRate" DECIMAL(9,6) NOT NULL,
    "termMonths" INTEGER NOT NULL,
    "instalment" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "interestMethod" "interest_method" NOT NULL,
    "repaymentFrequency" "repayment_frequency" NOT NULL,
    "principalBalance" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "interestBalance" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "feeBalance" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "penaltyBalance" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "totalPaid" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "balancesAsOfEntryId" TEXT,
    "disbursedAt" TIMESTAMP(3),
    "firstDueDate" DATE,
    "maturityDate" DATE,
    "lastPaymentAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "daysPastDue" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loan_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_entry" (
    "id" TEXT NOT NULL,
    "loanAccountId" TEXT NOT NULL,
    "periodNumber" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "openingBalance" DECIMAL(20,4) NOT NULL,
    "instalment" DECIMAL(20,4) NOT NULL,
    "principal" DECIMAL(20,4) NOT NULL,
    "interest" DECIMAL(20,4) NOT NULL,
    "closingBalance" DECIMAL(20,4) NOT NULL,
    "principalPaid" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "interestPaid" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "penaltyCharged" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "penaltyPaid" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "isSettled" BOOLEAN NOT NULL DEFAULT false,
    "settledAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "schedule_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entry" (
    "id" TEXT NOT NULL,
    "loanAccountId" TEXT NOT NULL,
    "sequenceNumber" INTEGER NOT NULL,
    "type" "ledger_entry_type" NOT NULL,
    "direction" TEXT NOT NULL,
    "amount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "balanceAfter" DECIMAL(20,4) NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT,
    "reversesEntryId" TEXT,
    "scheduleEntryId" TEXT,
    "description" TEXT,
    "postedByStaffId" TEXT,
    "postedBySystem" TEXT,
    "correlationId" TEXT,

    CONSTRAINT "ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "contract_contractNumber_key" ON "contract"("contractNumber");

-- CreateIndex
CREATE UNIQUE INDEX "contract_applicationId_key" ON "contract"("applicationId");

-- CreateIndex
CREATE INDEX "contract_status_issuedAt_idx" ON "contract"("status", "issuedAt");

-- CreateIndex
CREATE INDEX "contract_signature_contractId_signedAt_idx" ON "contract_signature"("contractId", "signedAt");

-- CreateIndex
CREATE INDEX "contract_signature_customerId_idx" ON "contract_signature"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "disbursement_idempotencyKey_key" ON "disbursement"("idempotencyKey");

-- CreateIndex
CREATE INDEX "disbursement_loanAccountId_status_idx" ON "disbursement"("loanAccountId", "status");

-- CreateIndex
CREATE INDEX "disbursement_status_requestedAt_idx" ON "disbursement"("status", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "loan_account_loanNumber_key" ON "loan_account"("loanNumber");

-- CreateIndex
CREATE UNIQUE INDEX "loan_account_contractId_key" ON "loan_account"("contractId");

-- CreateIndex
CREATE INDEX "loan_account_customerId_status_idx" ON "loan_account"("customerId", "status");

-- CreateIndex
CREATE INDEX "loan_account_status_daysPastDue_idx" ON "loan_account"("status", "daysPastDue");

-- CreateIndex
CREATE INDEX "loan_account_branchId_status_idx" ON "loan_account"("branchId", "status");

-- CreateIndex
CREATE INDEX "schedule_entry_loanAccountId_dueDate_idx" ON "schedule_entry"("loanAccountId", "dueDate");

-- CreateIndex
CREATE INDEX "schedule_entry_dueDate_isSettled_idx" ON "schedule_entry"("dueDate", "isSettled");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_entry_loanAccountId_revision_periodNumber_key" ON "schedule_entry"("loanAccountId", "revision", "periodNumber");

-- CreateIndex
CREATE INDEX "ledger_entry_loanAccountId_effectiveDate_idx" ON "ledger_entry"("loanAccountId", "effectiveDate");

-- CreateIndex
CREATE INDEX "ledger_entry_type_effectiveDate_idx" ON "ledger_entry"("type", "effectiveDate");

-- CreateIndex
CREATE INDEX "ledger_entry_sourceType_sourceId_idx" ON "ledger_entry"("sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entry_loanAccountId_sequenceNumber_key" ON "ledger_entry"("loanAccountId", "sequenceNumber");

-- AddForeignKey
ALTER TABLE "contract" ADD CONSTRAINT "contract_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_signature" ADD CONSTRAINT "contract_signature_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement" ADD CONSTRAINT "disbursement_loanAccountId_fkey" FOREIGN KEY ("loanAccountId") REFERENCES "loan_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_account" ADD CONSTRAINT "loan_account_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_account" ADD CONSTRAINT "loan_account_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_entry" ADD CONSTRAINT "schedule_entry_loanAccountId_fkey" FOREIGN KEY ("loanAccountId") REFERENCES "loan_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_loanAccountId_fkey" FOREIGN KEY ("loanAccountId") REFERENCES "loan_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
