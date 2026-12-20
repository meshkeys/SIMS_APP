-- Set-up now stops at the pillars and the team: organisation, vision,
-- pillars, team. Objectives, initiatives and tasks are added by the heads of
-- unit on the Plan page, not in set-up.
ALTER TABLE "Organisation" DROP CONSTRAINT IF EXISTS "Organisation_onboardingStep_check";

-- Workspaces part-way through resume at the nearest new step: anything past
-- the pillars (old 4–7) leaves the team step to do. Finished workspaces have
-- done every step.
--
-- Row-level security is forced on this table, which binds the table owner too
-- (only superusers skip it). With no tenant set, a non-superuser owner (as on
-- Render) would see no rows and change none, and the check below would fail.
-- Lift it for this update only, inside one statement (a DO block runs as a
-- whole or not at all), so it is never left lifted.
DO $$
BEGIN
  ALTER TABLE "Organisation" NO FORCE ROW LEVEL SECURITY;
  UPDATE "Organisation"
  SET "onboardingStep" = CASE
    WHEN "status" <> 'ONBOARDING' THEN 4
    ELSE LEAST("onboardingStep", 3)
  END;
  ALTER TABLE "Organisation" FORCE ROW LEVEL SECURITY;
END
$$;

ALTER TABLE "Organisation"
  ADD CONSTRAINT "Organisation_onboardingStep_check" CHECK ("onboardingStep" BETWEEN 0 AND 4);
