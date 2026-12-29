-- =====================================================================
-- Project approvers (slice 51i, ADR-079).
--
-- A project names who approves its budget and resource requests: a manager
-- below the MD/CEO, picked by department. A resource request goes to that
-- approver while its cost stays within the rules' limit, else to the
-- MD/CEO. Each request keeps who decides it and why. Requests sent before
-- this went to the Strategy Office and keep it.
-- =====================================================================

ALTER TABLE "Project" ADD COLUMN "approverId" UUID;
ALTER TABLE "Project"
  ADD CONSTRAINT "Project_approverId_fkey" FOREIGN KEY ("approverId")
  REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Project_approverId_idx" ON "Project"("approverId");

CREATE TYPE "ResourceDeciderLevel" AS ENUM ('APPROVER', 'CEO', 'STRATEGY_OFFICE');

ALTER TABLE "ProjectResource"
  ADD COLUMN "deciderLevel" "ResourceDeciderLevel" NOT NULL DEFAULT 'STRATEGY_OFFICE',
  ADD COLUMN "deciderId" UUID,
  ADD COLUMN "deciderReason" TEXT,
  -- Sent before approvers existed: it stays with the Strategy Office.
  ADD COLUMN "sentBeforeApprovers" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProjectResource"
  ADD CONSTRAINT "ProjectResource_deciderId_fkey" FOREIGN KEY ("deciderId")
  REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Only an approver is a named person; the MD/CEO level is any MD/CEO. An
-- approver whose membership is deleted leaves the request with the MD/CEO.
ALTER TABLE "ProjectResource"
  ADD CONSTRAINT "ProjectResource_decider_named_check"
  CHECK ("deciderId" IS NULL OR "deciderLevel" = 'APPROVER');

UPDATE "ProjectResource"
   SET "deciderReason" = 'Sent before project approvers were set up',
       "sentBeforeApprovers" = true
 WHERE "status" = 'REQUESTED';
CREATE INDEX "ProjectResource_deciderId_idx" ON "ProjectResource"("deciderId");
