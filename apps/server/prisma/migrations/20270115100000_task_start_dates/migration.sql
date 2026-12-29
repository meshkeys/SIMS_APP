-- =====================================================================
-- Task start dates (slice 56g, ADR-074).
--
-- A task may say when it starts as well as when it is due, so it shows
-- how long it runs. Both are optional; the due date is on or after the
-- start.
-- =====================================================================

-- AlterTable
ALTER TABLE "Task" ADD COLUMN "startDate" DATE;
