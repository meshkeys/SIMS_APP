-- =====================================================================
-- Board oversight (slice 56b, ADR-070).
--
-- Management alone sets a company's strategy and work; boards oversee it.
-- Anyone who can see a plan, a strategy element, an initiative or a
-- project may comment on it. Questions are answered by management and
-- closed by whoever asked; interventions, raised by the Board or a group
-- executive, also go to the MD/CEO. They are comments of two new kinds.
-- =====================================================================

-- AlterEnum
ALTER TYPE "CommentKind" ADD VALUE 'QUESTION';
ALTER TYPE "CommentKind" ADD VALUE 'INTERVENTION';

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN "resolvedById" UUID;

-- CreateIndex
CREATE INDEX "Comment_organisationId_kind_resolvedAt_idx" ON "Comment"("organisationId", "kind", "resolvedAt");

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
