-- Set-up now stops at the pillars and the team: organisation, vision,
-- pillars, team. Objectives, initiatives and tasks are added by the heads of
-- unit on the Plan page, not in set-up.
ALTER TABLE "Organisation" DROP CONSTRAINT "Organisation_onboardingStep_check";

-- Workspaces part-way through resume at the nearest new step: anything past
-- the pillars (old 4–7) leaves the team step to do. Finished workspaces have
-- done every step.
UPDATE "Organisation"
SET "onboardingStep" = CASE
  WHEN "status" <> 'ONBOARDING' THEN 4
  ELSE LEAST("onboardingStep", 3)
END;

ALTER TABLE "Organisation"
  ADD CONSTRAINT "Organisation_onboardingStep_check" CHECK ("onboardingStep" BETWEEN 0 AND 4);
