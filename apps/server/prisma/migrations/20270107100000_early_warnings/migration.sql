-- Early warning of slipping work (slice 51e, ADR-060): the warnings each
-- initiative's owner and sponsor were last alerted about, by kind.

-- AlterTable
ALTER TABLE "Initiative" ADD COLUMN     "earlyWarningsAlerted" TEXT[] DEFAULT ARRAY[]::TEXT[];

