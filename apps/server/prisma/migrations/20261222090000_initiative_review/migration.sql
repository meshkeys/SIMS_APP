-- Initiatives no longer wait for approval: they go ahead, marked "to be
-- reviewed" until the Strategy Office or MD/CEO reviews them (ADR-038).
ALTER TABLE "Initiative" ADD COLUMN "reviewedAt" TIMESTAMP(3);
ALTER TABLE "Initiative" ADD COLUMN "reviewedById" UUID;

ALTER TABLE "Initiative" ADD CONSTRAINT "Initiative_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Initiative_organisationId_reviewedAt_idx" ON "Initiative"("organisationId", "reviewedAt");

-- Anything already approved, or further on, counts as reviewed when it was
-- last changed. Proposals waiting for approval become drafts to be reviewed.
-- Row-level security is forced on this table, which binds the table owner too
-- (only superusers skip it): lift it for these updates only, inside one
-- statement (a DO block runs as a whole or not at all), or a non-superuser
-- owner (as on Render) would change no rows.
DO $$
BEGIN
  ALTER TABLE "Initiative" NO FORCE ROW LEVEL SECURITY;

  UPDATE "Initiative"
  SET "reviewedAt" = COALESCE("activatedAt", "updatedAt")
  WHERE "status" NOT IN ('DRAFT', 'PROPOSED');

  UPDATE "Initiative" SET "status" = 'DRAFT' WHERE "status" = 'PROPOSED';

  ALTER TABLE "Initiative" FORCE ROW LEVEL SECURITY;
END
$$;
