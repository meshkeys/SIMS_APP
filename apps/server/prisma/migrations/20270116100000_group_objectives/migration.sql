-- =====================================================================
-- Group objectives (slice 56c, ADR-075).
--
-- A subsidiary may link any of its strategy elements to an element of its
-- parent company's plan: the group objective it contributes to. Optional.
--
-- Companies stay walled apart by row-level security. Two narrow SECURITY
-- DEFINER functions read across the wall, each with only what it needs:
--
--   sims_group_elements(org)       the parent's plan elements, for a
--                                  subsidiary to choose from;
--   sims_group_contributions(org)  a parent's subsidiaries' elements that
--                                  are linked to its own, with their scores.
--
-- The API always calls them with the caller's own organisation.
-- =====================================================================

-- AlterTable
ALTER TABLE "StrategyElement" ADD COLUMN "groupElementId" UUID;

-- The group element may be in another company: the key is on id alone.
-- Referential checks and actions skip row-level security, so deleting a
-- group element clears the links in its subsidiaries.
ALTER TABLE "StrategyElement"
  ADD CONSTRAINT "StrategyElement_groupElementId_fkey"
  FOREIGN KEY ("groupElementId") REFERENCES "StrategyElement"(id)
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StrategyElement"
  ADD CONSTRAINT "StrategyElement_groupElement_not_self"
  CHECK ("groupElementId" IS NULL OR "groupElementId" <> id);

CREATE INDEX "StrategyElement_groupElementId_idx" ON "StrategyElement"("groupElementId");

-- As for sign-in (20261219090000): on managed databases the owner is held
-- to row-level security too, so let it read the tables these functions
-- join. The app role's view is unchanged.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['StrategyElement', 'StrategicPlan', 'FrameworkLevel'] LOOP
    EXECUTE format(
      'CREATE POLICY owner_lookup ON %I FOR SELECT TO %I USING (true)',
      t, current_user
    );
  END LOOP;
END;
$$;

-- The parent company's plans and their elements, for the subsidiary
-- p_org to link to. Nothing for a company without a parent.
CREATE FUNCTION sims_group_elements(p_org uuid)
RETURNS TABLE (
  organisation_id uuid,
  organisation_name text,
  plan_id uuid,
  plan_name text,
  plan_status "PlanStatus",
  plan_start date,
  plan_end date,
  element_id uuid,
  parent_id uuid,
  depth int,
  level_label text,
  code text,
  title text,
  sort_order int
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, p.name, pl.id, pl.name, pl.status, pl."startDate", pl."endDate",
         e.id, e."parentId", l.depth, l.label, e.code, e.title, e."sortOrder"
  FROM "Organisation" c
  JOIN "Organisation" p ON p.id = c."parentId"
  JOIN "StrategicPlan" pl ON pl."organisationId" = p.id AND pl.status <> 'ARCHIVED'
  JOIN "StrategyElement" e ON e."planId" = pl.id
  JOIN "FrameworkLevel" l ON l.id = e."levelId"
  WHERE c.id = p_org
  ORDER BY pl.id, l.depth, e."sortOrder", e.code;
$$;

-- For the parent p_org: its active subsidiaries' elements linked to its own,
-- with their scores. Nothing else of the subsidiaries is read.
CREATE FUNCTION sims_group_contributions(p_org uuid)
RETURNS TABLE (
  organisation_id uuid,
  organisation_name text,
  group_element_id uuid,
  element_id uuid,
  code text,
  title text,
  level_label text,
  execution_score numeric,
  impact_score numeric,
  health "Health"
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id, s.name, e."groupElementId", e.id, e.code, e.title, l.label,
         e."executionScore", e."impactScore", e.health
  FROM "Organisation" s
  JOIN "StrategyElement" e ON e."organisationId" = s.id
  JOIN "StrategicPlan" pl ON pl.id = e."planId" AND pl.status <> 'ARCHIVED'
  JOIN "FrameworkLevel" l ON l.id = e."levelId"
  JOIN "StrategyElement" g ON g.id = e."groupElementId" AND g."organisationId" = p_org
  WHERE s."parentId" = p_org AND s.status = 'ACTIVE'
  ORDER BY s.name, e.code;
$$;

REVOKE ALL ON FUNCTION sims_group_elements(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION sims_group_contributions(uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sims_app') THEN
    GRANT EXECUTE ON FUNCTION sims_group_elements(uuid) TO sims_app;
    GRANT EXECUTE ON FUNCTION sims_group_contributions(uuid) TO sims_app;
  END IF;
END;
$$;
