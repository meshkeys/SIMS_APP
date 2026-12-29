-- =====================================================================
-- The reporting line (slice 56e2, ADR-072).
--
-- The rules gain who checks a monthly update and in what order (JSON in
-- Ruleset.config, defaults for stored rulesets). A period copies them when
-- it opens; an update records the line manager who must check it first and
-- when they did.
-- =====================================================================

-- AlterTable
ALTER TABLE "ReportingPeriod" ADD COLUMN "lineManagerFirst" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "sponsorConfirms" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "StatusUpdate" ADD COLUMN "lineManagerId" UUID,
ADD COLUMN "endorsedAt" TIMESTAMP(3),
ADD COLUMN "endorsedById" UUID;

-- CreateIndex
CREATE INDEX "StatusUpdate_lineManagerId_idx" ON "StatusUpdate"("lineManagerId");

-- AddForeignKey
ALTER TABLE "StatusUpdate" ADD CONSTRAINT "StatusUpdate_lineManagerId_fkey" FOREIGN KEY ("lineManagerId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
