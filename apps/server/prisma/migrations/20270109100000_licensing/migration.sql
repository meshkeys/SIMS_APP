-- =====================================================================
-- Licensing (slice 55, ADR-068).
--
-- "Installation" is the install itself, not a tenant's data: one row,
-- holding the day the install first started (the 30-day trial runs from
-- it) and the licence a system administrator pasted in Administration.
-- It has no "organisationId", so no row-level security: every organisation
-- on the install shares the one licence.
-- =====================================================================

-- CreateTable
CREATE TABLE "Installation" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "licence" TEXT,
    "licenceInstalledAt" TIMESTAMP(3),
    "licenceInstalledBy" TEXT,

    CONSTRAINT "Installation_pkey" PRIMARY KEY ("id")
);

-- Exactly one row, created now: an install upgraded to this version starts
-- its trial today.
ALTER TABLE "Installation" ADD CONSTRAINT "Installation_single_row" CHECK ("id" = 1);
INSERT INTO "Installation" ("id") VALUES (1);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sims_app') THEN
    REVOKE DELETE, TRUNCATE ON "Installation" FROM sims_app;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------
-- What the licence limits count, across every organisation on the
-- install. SECURITY DEFINER, like the sign-in lookups: it returns four
-- numbers and nothing about who or which organisation. Closed
-- organisations do not count.
--   users                people with an active membership anywhere
--   organisations        organisations not closed
--   pending_invitations  unexpired invitations to people not yet counted,
--                        leaving out p_email (the person being invited again)
--   user_counted         whether p_user_id is already one of `users`
-- ---------------------------------------------------------------------
CREATE FUNCTION sims_licence_usage(p_user_id uuid, p_email text)
RETURNS TABLE (
  users                bigint,
  organisations        bigint,
  pending_invitations  bigint,
  user_counted         boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH active AS (
    SELECT DISTINCT m."userId" AS user_id
    FROM "Membership" m
    JOIN "Organisation" o ON o.id = m."organisationId"
    WHERE m.status = 'ACTIVE' AND o.status <> 'CLOSED'
  )
  SELECT
    (SELECT count(*) FROM active),
    (SELECT count(*) FROM "Organisation" o WHERE o.status <> 'CLOSED'),
    (SELECT count(DISTINCT lower(i.email))
       FROM "Invitation" i
       JOIN "Organisation" o ON o.id = i."organisationId"
      WHERE i."acceptedAt" IS NULL AND i."revokedAt" IS NULL
        AND i."expiresAt" > now() AND o.status <> 'CLOSED'
        AND (p_email IS NULL OR lower(i.email) <> lower(p_email))
        AND NOT EXISTS (
          SELECT 1 FROM active a JOIN "User" u ON u.id = a.user_id
          WHERE u.email = lower(i.email))),
    EXISTS (SELECT 1 FROM active a WHERE a.user_id = p_user_id);
$$;

REVOKE ALL ON FUNCTION sims_licence_usage(uuid, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sims_app') THEN
    GRANT EXECUTE ON FUNCTION sims_licence_usage(uuid, text) TO sims_app;
  END IF;
END;
$$;
