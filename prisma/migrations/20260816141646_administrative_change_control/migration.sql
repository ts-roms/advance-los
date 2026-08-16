-- CreateEnum
CREATE TYPE "admin_change_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPLIED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "admin_change_entity" AS ENUM ('STAFF_USER', 'ROLE', 'BRANCH', 'APPROVAL_MATRIX', 'NOTIFICATION_TEMPLATE');

-- CreateEnum
CREATE TYPE "admin_change_operation" AS ENUM ('CREATE', 'UPDATE');

-- CreateTable
CREATE TABLE "admin_change_request" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "entity" "admin_change_entity" NOT NULL,
    "operation" "admin_change_operation" NOT NULL,
    "targetId" TEXT,
    "targetLabel" TEXT NOT NULL,
    "status" "admin_change_status" NOT NULL DEFAULT 'DRAFT',
    "proposed" JSONB NOT NULL,
    "baseline" JSONB,
    "changeReason" TEXT NOT NULL,
    "requestedByStaffId" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "decidedByStaffId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_change_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_change_request_reference_key" ON "admin_change_request"("reference");

-- CreateIndex
CREATE INDEX "admin_change_request_status_requestedAt_idx" ON "admin_change_request"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "admin_change_request_entity_targetId_status_idx" ON "admin_change_request"("entity", "targetId", "status");

-- CreateIndex
CREATE INDEX "admin_change_request_requestedByStaffId_idx" ON "admin_change_request"("requestedByStaffId");

-- ---------------------------------------------------------------------------
-- Human-facing change references.
--
-- A sequence for the same reason application and receipt numbers use one:
-- `max(reference) + 1` collides the moment two administrators raise a change in
-- the same instant, and two requests sharing a reference is a defect that
-- surfaces in a conversation about which one was approved.
-- ---------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS admin_change_number_seq
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO CYCLE;

COMMENT ON SEQUENCE admin_change_number_seq IS
  'Feeds the NNNNNN part of CHG-YYYY-NNNNNN. Gaps are expected and harmless.';

-- ---------------------------------------------------------------------------
-- At most one open request per record.
--
-- The service checks for an open request before raising a new one, but a check
-- followed by an insert is a race: two administrators submitting at the same
-- moment both read "none open" and both write. Two pending changes against one
-- role invite approving the older after the newer and silently reverting it.
--
-- Partial, so decided requests do not occupy the slot — a record may accumulate
-- any number of applied, rejected and withdrawn changes over its life, and only
-- the undecided ones are exclusive. CREATE requests carry a null `targetId` and
-- are unconstrained by construction: there is no existing row for them to
-- conflict over.
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX admin_change_request_one_open_per_target
  ON admin_change_request (entity, "targetId")
  WHERE status IN ('DRAFT', 'PENDING_APPROVAL') AND "targetId" IS NOT NULL;
