-- Pillars stand alone (ADR-039). An earlier set-up step built the top level's
-- name and code prefix from whatever was typed, so some workspaces named the
-- level after a pillar ("Business Growth and Development", prefix BGAD) or
-- numbered it ("Strategic pillar 1", prefix SP1). Every screen then used that
-- name for all pillars and coded them BGAD1, BGAD2, as if they belonged to the
-- first. Such a level goes back to "Strategic pillar" (P), its pillars are
-- renumbered P1, P2… in their order, and generated objective codes under them
-- follow (O2.1 under P2). Codes people typed themselves are kept.
--
-- A level counts as misnamed when its name ends in a number, its prefix has
-- four or more characters (a four-word name), or its name is the title of an
-- item in the same plan.
--
-- Row-level security is forced on these tables and binds the table owner too:
-- it is lifted for this one statement only (a DO block runs as a whole or not
-- at all), or a non-superuser owner (as on Render) would change no rows.
DO $$
BEGIN
  ALTER TABLE "FrameworkLevel" NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE "StrategyElement" NO FORCE ROW LEVEL SECURITY;

  CREATE TEMP TABLE misnamed_level AS
  SELECT l."id", l."planId"
  FROM "FrameworkLevel" l
  WHERE l."depth" = 1
    AND (
      l."label" ~ '[0-9]\s*$'
      OR length(coalesce(l."codePrefix", '')) >= 4
      OR EXISTS (
        SELECT 1 FROM "StrategyElement" e
        WHERE e."planId" = l."planId"
          AND lower(trim(e."title")) = lower(trim(l."label"))
      )
    );

  UPDATE "FrameworkLevel" l
  SET "label" = 'Strategic pillar',
      "pluralLabel" = 'Strategic pillars',
      "codePrefix" = 'P',
      "updatedAt" = now()
  FROM misnamed_level m
  WHERE l."id" = m."id";

  -- The pillars, numbered in their order. Codes are unique per plan, so
  -- everything moves to a temporary code first.
  CREATE TEMP TABLE pillar_number AS
  SELECT e."id", e."planId",
         row_number() OVER (
           PARTITION BY e."levelId" ORDER BY e."sortOrder", e."createdAt", e."id"
         ) AS n
  FROM "StrategyElement" e
  JOIN misnamed_level m ON m."id" = e."levelId";

  UPDATE "StrategyElement" e SET "code" = '#' || e."id"
  FROM pillar_number p WHERE e."id" = p."id";
  UPDATE "StrategyElement" e SET "code" = 'P' || p."n", "updatedAt" = now()
  FROM pillar_number p WHERE e."id" = p."id";

  -- Objectives directly under them whose code was generated (prefix of their
  -- level, then two numbers) follow their pillar's new number.
  CREATE TEMP TABLE objective_number AS
  SELECT e."id", l."codePrefix" AS prefix, p."n" AS pillar,
         row_number() OVER (
           PARTITION BY e."parentId" ORDER BY e."sortOrder", e."createdAt", e."id"
         ) AS n
  FROM "StrategyElement" e
  JOIN pillar_number p ON p."id" = e."parentId"
  JOIN "FrameworkLevel" l ON l."id" = e."levelId"
  WHERE l."codePrefix" IS NOT NULL
    AND e."code" ~ ('^' || l."codePrefix" || '[0-9]+\.[0-9]+$');

  UPDATE "StrategyElement" e SET "code" = '#' || e."id"
  FROM objective_number o WHERE e."id" = o."id";
  UPDATE "StrategyElement" e
  SET "code" = o.prefix || o.pillar || '.' || o."n", "updatedAt" = now()
  FROM objective_number o WHERE e."id" = o."id";

  DROP TABLE objective_number;
  DROP TABLE pillar_number;
  DROP TABLE misnamed_level;

  ALTER TABLE "FrameworkLevel" FORCE ROW LEVEL SECURITY;
  ALTER TABLE "StrategyElement" FORCE ROW LEVEL SECURITY;
END
$$;
