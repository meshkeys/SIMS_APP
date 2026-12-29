-- =====================================================================
-- Group oversight: one view comparing the companies of a group
-- (slice 56d, ADR-076).
--
-- sims_group_overview(org, now) returns, for a parent and each of its
-- subsidiaries, totals only: how many initiatives are delivering and their
-- health, average verified and planned progress, open risks and issues,
-- budget and spend in the company's own currency, and the last locked
-- cycle. No initiative, risk or person is named. SECURITY DEFINER because
-- row-level security lets a company read only its own rows; the API calls
-- it with the caller's own organisation, so a subsidiary gets nothing.
-- =====================================================================

-- As before (20261219090000, 20270116100000): on managed databases the
-- owner is held to row-level security, so let it read what this joins.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Initiative', 'RiskIssue', 'ReportingPeriod'] LOOP
    EXECUTE format(
      'CREATE POLICY owner_lookup ON %I FOR SELECT TO %I USING (true)',
      t, current_user
    );
  END LOOP;
END;
$$;

CREATE FUNCTION sims_group_overview(p_org uuid, p_now timestamp(3))
RETURNS TABLE (
  organisation_id      uuid,
  name                 text,
  relation             text,
  status               "OrganisationStatus",
  currency             text,
  active_initiatives   int,
  on_hold_initiatives  int,
  green                int,
  amber                int,
  red                  int,
  unknown              int,
  verified_progress    numeric,
  planned_progress     numeric,
  open_risks           int,
  high_risks           int,
  open_issues          int,
  baseline_budget      numeric,
  spent                numeric,
  last_period_name     text,
  last_period_locked_at timestamp(3)
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH companies AS (
    SELECT o.id, o.name, 'PARENT'::text AS relation, o.status, o.currency, 0 AS ord
    FROM "Organisation" o
    WHERE o.id = p_org AND o."parentId" IS NULL
      AND EXISTS (SELECT 1 FROM "Organisation" s WHERE s."parentId" = p_org)
    UNION ALL
    SELECT s.id, s.name, 'SUBSIDIARY', s.status, s.currency, 1
    FROM "Organisation" s
    WHERE s."parentId" = p_org
  ),
  initiatives AS (
    SELECT i."organisationId" AS org, i.status, i."verifiedProgress", i."plannedProgress",
           i."baselineBudget", i."spentToDate",
           CASE WHEN i."healthOverride" IS NOT NULL AND i."overrideExpiresAt" > p_now
                THEN i."healthOverride" ELSE i."calculatedHealth" END AS health
    FROM "Initiative" i
    JOIN companies c ON c.id = i."organisationId"
    JOIN "StrategicPlan" pl ON pl.id = i."planId" AND pl.status <> 'ARCHIVED'
  ),
  work AS (
    SELECT org,
      count(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
      count(*) FILTER (WHERE status = 'ON_HOLD')::int AS on_hold,
      count(*) FILTER (WHERE status = 'ACTIVE' AND health = 'GREEN')::int AS green,
      count(*) FILTER (WHERE status = 'ACTIVE' AND health = 'AMBER')::int AS amber,
      count(*) FILTER (WHERE status = 'ACTIVE' AND health = 'RED')::int AS red,
      count(*) FILTER (WHERE status = 'ACTIVE' AND health = 'UNKNOWN')::int AS unknown,
      round(avg("verifiedProgress") FILTER (WHERE status = 'ACTIVE'), 1) AS verified,
      round(avg("plannedProgress") FILTER (WHERE status = 'ACTIVE'), 1) AS planned,
      sum("baselineBudget") FILTER (WHERE status IN ('ACTIVE', 'ON_HOLD')) AS budget,
      sum("spentToDate") FILTER (WHERE status IN ('ACTIVE', 'ON_HOLD')) AS spent
    FROM initiatives
    GROUP BY org
  ),
  risks AS (
    SELECT r."organisationId" AS org,
      count(*) FILTER (WHERE r.type = 'RISK')::int AS open_risks,
      count(*) FILTER (WHERE r.type = 'RISK' AND r.severity IN ('HIGH', 'CRITICAL'))::int AS high_risks,
      count(*) FILTER (WHERE r.type = 'ISSUE')::int AS open_issues
    FROM "RiskIssue" r
    JOIN companies c ON c.id = r."organisationId"
    WHERE r.status = 'OPEN'
    GROUP BY r."organisationId"
  ),
  periods AS (
    SELECT DISTINCT ON (p."organisationId") p."organisationId" AS org, p.name, p."lockedAt"
    FROM "ReportingPeriod" p
    JOIN companies c ON c.id = p."organisationId"
    WHERE p.status = 'LOCKED'
    ORDER BY p."organisationId", p."lockedAt" DESC NULLS LAST
  )
  SELECT c.id, c.name, c.relation, c.status, c.currency,
         coalesce(w.active, 0), coalesce(w.on_hold, 0),
         coalesce(w.green, 0), coalesce(w.amber, 0), coalesce(w.red, 0), coalesce(w.unknown, 0),
         w.verified, w.planned,
         coalesce(r.open_risks, 0), coalesce(r.high_risks, 0), coalesce(r.open_issues, 0),
         w.budget, w.spent,
         p.name, p."lockedAt"
  FROM companies c
  LEFT JOIN work w ON w.org = c.id
  LEFT JOIN risks r ON r.org = c.id
  LEFT JOIN periods p ON p.org = c.id
  ORDER BY c.ord, c.name;
$$;

REVOKE ALL ON FUNCTION sims_group_overview(uuid, timestamp) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sims_app') THEN
    GRANT EXECUTE ON FUNCTION sims_group_overview(uuid, timestamp) TO sims_app;
  END IF;
END;
$$;
