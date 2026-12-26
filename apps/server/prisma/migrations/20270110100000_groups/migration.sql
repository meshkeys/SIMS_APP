-- =====================================================================
-- Groups of companies (slice 56a, ADR-069).
--
-- A parent organisation and its subsidiaries, one level deep. People the
-- parent's administrator chooses get a group role there, and through it a
-- view-only GROUP membership in every subsidiary. Sister companies stay
-- apart: nothing here lets one subsidiary see another.
-- =====================================================================

-- AlterEnum
ALTER TYPE "MembershipStatus" ADD VALUE 'GROUP';

-- CreateEnum
CREATE TYPE "GroupRole" AS ENUM ('GROUP_EXECUTIVE', 'GROUP_BOARD');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN "parentId" UUID;
ALTER TABLE "Membership" ADD COLUMN "groupRole" "GroupRole",
ADD COLUMN "viaGroup" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Organisation_parentId_idx" ON "Organisation"("parentId");

-- AddForeignKey
ALTER TABLE "Organisation" ADD CONSTRAINT "Organisation_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Not its own parent.
ALTER TABLE "Organisation" ADD CONSTRAINT "Organisation_parent_not_self" CHECK ("parentId" IS NULL OR "parentId" <> id);

-- ---------------------------------------------------------------------
-- A company's group: its parent and its subsidiaries, with only what is
-- needed to list them. SECURITY DEFINER because row-level security lets an
-- organisation see only its own row. The API calls it with the caller's own
-- organisation, so a subsidiary learns its parent, never its sisters.
-- ---------------------------------------------------------------------
CREATE FUNCTION sims_organisation_group(p_org uuid)
RETURNS TABLE (
  organisation_id  uuid,
  name             text,
  slug             text,
  status           "OrganisationStatus",
  relation         text,
  created_at       timestamp(3)
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, p.name, p.slug, p.status, 'PARENT', p."createdAt"
  FROM "Organisation" c JOIN "Organisation" p ON p.id = c."parentId"
  WHERE c.id = p_org
  UNION ALL
  SELECT s.id, s.name, s.slug, s.status, 'SUBSIDIARY', s."createdAt"
  FROM "Organisation" s
  WHERE s."parentId" = p_org
  ORDER BY 5, 2;
$$;

REVOKE ALL ON FUNCTION sims_organisation_group(uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sims_app') THEN
    GRANT EXECUTE ON FUNCTION sims_organisation_group(uuid) TO sims_app;
  END IF;
END;
$$;
