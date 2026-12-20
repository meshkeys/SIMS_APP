-- Set-up now has seven steps: organisation, vision, pillars, objectives,
-- initiatives, team, tasks (was organisation, framework, vision,
-- governance, team).
ALTER TABLE "Organisation" DROP CONSTRAINT "Organisation_onboardingStep_check";
ALTER TABLE "Organisation"
  ADD CONSTRAINT "Organisation_onboardingStep_check" CHECK ("onboardingStep" BETWEEN 0 AND 7);

-- Workspaces part-way through resume at the nearest new step: the vision
-- (old step 3) is the new step 2; the framework alone (old 2) leaves the
-- vision still to do. Finished workspaces have done every step.
UPDATE "Organisation"
SET "onboardingStep" = CASE
  WHEN "status" <> 'ONBOARDING' THEN 7
  WHEN "onboardingStep" >= 3 THEN 2
  ELSE LEAST("onboardingStep", 1)
END;
