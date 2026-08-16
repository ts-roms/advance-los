-- CreateEnum
CREATE TYPE "servicing_run_status" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "servicing_run" (
    "id" TEXT NOT NULL,
    "runDate" DATE NOT NULL,
    "status" "servicing_run_status" NOT NULL DEFAULT 'IN_PROGRESS',
    "claimedBy" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "loansExamined" INTEGER NOT NULL DEFAULT 0,
    "accrualsPosted" INTEGER NOT NULL DEFAULT 0,
    "penaltiesCharged" INTEGER NOT NULL DEFAULT 0,
    "loansInArrears" INTEGER NOT NULL DEFAULT 0,
    "failures" JSONB,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "servicing_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "servicing_run_status_startedAt_idx" ON "servicing_run"("status", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "servicing_run_runDate_key" ON "servicing_run"("runDate");
