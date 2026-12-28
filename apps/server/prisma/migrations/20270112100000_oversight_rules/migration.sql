-- =====================================================================
-- Board oversight rules (slice 56e, ADR-071).
--
-- The rules gain how often the Board reviews, whether group executives may
-- intervene and how long management has to answer (JSON in Ruleset.config,
-- defaults for stored rulesets). A question or intervention left unanswered
-- past its answer time is escalated to the MD/CEO and the Strategy Office
-- once; this records when.
-- =====================================================================

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN "escalatedAt" TIMESTAMP(3);
