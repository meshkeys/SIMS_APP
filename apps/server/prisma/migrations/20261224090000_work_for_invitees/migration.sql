-- Work for people invited who have not joined yet (ADR-040). A task or an
-- initiative can wait on an invitation; accepting it hands the work to the
-- new member. Re-inviting carries it to the new invitation; revoking frees it.
ALTER TABLE "Invitation" ADD COLUMN IF NOT EXISTS "name" TEXT;

ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "assigneeInvitationId" UUID;
ALTER TABLE "Initiative" ADD COLUMN IF NOT EXISTS "ownerInvitationId" UUID;

ALTER TABLE "Task" DROP CONSTRAINT IF EXISTS "Task_assigneeInvitationId_fkey";
ALTER TABLE "Task" ADD CONSTRAINT "Task_assigneeInvitationId_fkey"
  FOREIGN KEY ("assigneeInvitationId") REFERENCES "Invitation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Initiative" DROP CONSTRAINT IF EXISTS "Initiative_ownerInvitationId_fkey";
ALTER TABLE "Initiative" ADD CONSTRAINT "Initiative_ownerInvitationId_fkey"
  FOREIGN KEY ("ownerInvitationId") REFERENCES "Invitation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "Task_assigneeInvitationId_idx" ON "Task"("assigneeInvitationId");
CREATE INDEX IF NOT EXISTS "Initiative_ownerInvitationId_idx" ON "Initiative"("ownerInvitationId");

-- A member or an invitee, never both.
ALTER TABLE "Task" DROP CONSTRAINT IF EXISTS "Task_one_assignee_check";
ALTER TABLE "Task" ADD CONSTRAINT "Task_one_assignee_check"
  CHECK ("assigneeId" IS NULL OR "assigneeInvitationId" IS NULL);
ALTER TABLE "Initiative" DROP CONSTRAINT IF EXISTS "Initiative_one_owner_check";
ALTER TABLE "Initiative" ADD CONSTRAINT "Initiative_one_owner_check"
  CHECK ("ownerId" IS NULL OR "ownerInvitationId" IS NULL);
