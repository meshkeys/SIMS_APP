-- =====================================================================
-- Group Board packs (slice 56d2, ADR-077).
--
-- When a holding company locks a cycle, its snapshot freezes, for each
-- subsidiary, what that company's own latest locked cycle reported: its
-- name and lock time, initiative totals by health, average verified and
-- planned progress, and its objectives linked to the holding company's,
-- with their scores at that lock. Approved figures only: nothing live.
--
-- sims_group_snapshots(org, at) reads them. SECURITY DEFINER because
-- row-level security lets a company read only its own rows; it is called
-- with the caller's own organisation, so a subsidiary gets nothing and no
-- initiative, risk or person is named.
-- =====================================================================

-- As before (20270117100000): on managed databases the owner is held to
-- row-level security, so let it read the snapshots this unpacks.
DO $$
BEGIN
  EXECUTE format(
    'CREATE POLICY owner_lookup ON %I FOR SELECT TO %I USING (true)',
    'ReportSnapshot', current_user
  );
END;
$$;

CREATE FUNCTION sims_group_snapshots(p_org uuid, p_at timestamp(3))
RETURNS TABLE (
  organisation_id   uuid,
  name              text,
  period_name       text,
  locked_at         timestamp(3),
  initiatives       int,
  green             int,
  amber             int,
  red               int,
  unknown           int,
  verified_progress numeric,
  planned_progress  numeric,
  contributions     jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH companies AS (
    SELECT s.id, s.name
    FROM "Organisation" s
    JOIN "Organisation" p ON p.id = s."parentId" AND p."parentId" IS NULL
    WHERE s."parentId" = p_org
  ),
  latest AS (
    SELECT DISTINCT ON (r."organisationId")
           r."organisationId" AS org, rp.name AS period_name, rp."lockedAt", r.data
    FROM "ReportSnapshot" r
    JOIN companies c ON c.id = r."organisationId"
    JOIN "ReportingPeriod" rp ON rp.id = r."periodId" AND rp."organisationId" = r."organisationId"
    WHERE r.kind = 'PERIOD_LOCK'
      AND rp.status = 'LOCKED'
      AND rp."lockedAt" <= p_at
      AND r.data ->> 'version' = '2'
    ORDER BY r."organisationId", rp."lockedAt" DESC, r."createdAt" DESC
  )
  SELECT c.id, c.name, l.period_name, l."lockedAt",
         coalesce((l.data -> 'totals' ->> 'initiatives')::int, 0),
         coalesce((l.data -> 'totals' -> 'byHealth' ->> 'GREEN')::int, 0),
         coalesce((l.data -> 'totals' -> 'byHealth' ->> 'AMBER')::int, 0),
         coalesce((l.data -> 'totals' -> 'byHealth' ->> 'RED')::int, 0),
         coalesce((l.data -> 'totals' -> 'byHealth' ->> 'UNKNOWN')::int, 0),
         (SELECT round(avg((i ->> 'verifiedProgress')::numeric), 1)
            FROM jsonb_array_elements(l.data -> 'initiatives') i
           WHERE i ->> 'status' = 'ACTIVE'),
         (SELECT round(avg((i ->> 'plannedProgress')::numeric), 1)
            FROM jsonb_array_elements(l.data -> 'initiatives') i
           WHERE i ->> 'status' = 'ACTIVE'),
         coalesce((
           SELECT jsonb_agg(jsonb_build_object(
                    'groupElementId', se."groupElementId",
                    'groupCode', g.code,
                    'groupTitle', g.title,
                    'code', e ->> 'code',
                    'title', e ->> 'title',
                    'health', e ->> 'health',
                    'executionScore', e -> 'executionScore',
                    'impactScore', e -> 'impactScore'
                  ) ORDER BY g.code, e ->> 'code')
             FROM jsonb_array_elements(l.data -> 'elements') e
             JOIN "StrategyElement" se
               ON se.id = (e ->> 'id')::uuid AND se."organisationId" = c.id
             JOIN "StrategyElement" g
               ON g.id = se."groupElementId" AND g."organisationId" = p_org
         ), '[]'::jsonb)
  FROM companies c
  LEFT JOIN latest l ON l.org = c.id
  ORDER BY c.name;
$$;

REVOKE ALL ON FUNCTION sims_group_snapshots(uuid, timestamp) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sims_app') THEN
    GRANT EXECUTE ON FUNCTION sims_group_snapshots(uuid, timestamp) TO sims_app;
  END IF;
END;
$$;
