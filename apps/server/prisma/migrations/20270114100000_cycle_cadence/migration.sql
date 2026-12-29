-- =====================================================================
-- Cycles every two weeks (slice 56f, ADR-073).
--
-- The rules' cadence gains FORTNIGHTLY (JSON in Ruleset.config). A period
-- records the cadence it was opened with, so its screens and the next
-- cycle's suggested dates follow it.
-- =====================================================================

-- AlterTable
ALTER TABLE "ReportingPeriod" ADD COLUMN "cadence" TEXT NOT NULL DEFAULT 'MONTHLY';
