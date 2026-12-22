-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "alertEmails" TEXT NOT NULL DEFAULT 'IMMEDIATE';

-- CreateTable
CREATE TABLE "Alert" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "actorId" UUID,
    "subject" TEXT NOT NULL,
    "subjectId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "context" TEXT,
    "change" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "emailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Alert_organisationId_membershipId_readAt_createdAt_idx" ON "Alert"("organisationId", "membershipId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "Alert_organisationId_emailedAt_createdAt_idx" ON "Alert"("organisationId", "emailedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_membershipId_organisationId_fkey" FOREIGN KEY ("membershipId", "organisationId") REFERENCES "Membership"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Row-level security: each organisation sees only its own rows.
SELECT sims_enable_tenant_rls('"Alert"');

-- What each person chose for emails about changes to their work.
ALTER TABLE "Membership"
  ADD CONSTRAINT "Membership_alertEmails_check"
  CHECK ("alertEmails" IN ('IMMEDIATE', 'DAILY', 'OFF'));

-- The organisations with alerts waiting to go out by email at once
-- (slice 49b). Security definer: the timer runs for no one organisation.
CREATE OR REPLACE FUNCTION sims_alert_organisations(since timestamp)
RETURNS TABLE (organisation_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT a."organisationId"
  FROM "Alert" a
  JOIN "Membership" m ON m.id = a."membershipId"
  JOIN "Organisation" o ON o.id = a."organisationId"
  WHERE a."emailedAt" IS NULL
    AND a."createdAt" >= since
    AND m."alertEmails" = 'IMMEDIATE'
    AND o.status = 'ACTIVE'
  ORDER BY 1;
$$;

REVOKE ALL ON FUNCTION sims_alert_organisations(timestamp) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sims_app') THEN
    GRANT EXECUTE ON FUNCTION sims_alert_organisations(timestamp) TO sims_app;
  END IF;
END;
$$;
