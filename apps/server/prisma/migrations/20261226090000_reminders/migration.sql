-- =====================================================================
-- Reminder emails on a timer (ADR-043).
--
-- Organisation: reminder settings and the local dates the daily and
-- weekly runs last went out. Membership: each person's own on/off.
-- Invitation: when someone invited was last reminded of waiting work.
-- Notification: a dedupe key, so a reminder is never sent twice.
--
-- Written to be re-runnable (Prisma does not wrap a migration in a
-- transaction): every step checks whether it is already done.
-- =====================================================================

ALTER TABLE "Organisation"
  ADD COLUMN IF NOT EXISTS "remindersEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "reminderDay" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "reminderHour" INTEGER NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS "dueSoonDays" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "remindersDailyOn" DATE,
  ADD COLUMN IF NOT EXISTS "remindersWeeklyOn" DATE;

ALTER TABLE "Organisation" DROP CONSTRAINT IF EXISTS "Organisation_reminder_settings_check";
ALTER TABLE "Organisation" ADD CONSTRAINT "Organisation_reminder_settings_check" CHECK (
  "reminderDay" BETWEEN 1 AND 7
  AND "reminderHour" BETWEEN 0 AND 23
  AND "dueSoonDays" BETWEEN 0 AND 14
);

ALTER TABLE "Membership"
  ADD COLUMN IF NOT EXISTS "emailReminders" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Invitation"
  ADD COLUMN IF NOT EXISTS "remindedAt" TIMESTAMP(3);

ALTER TABLE "Notification"
  ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Notification_membershipId_dedupeKey_key"
  ON "Notification"("membershipId", "dedupeKey");

-- ---------------------------------------------------------------------
-- The timer runs outside any organisation, so row-level security hides
-- every organisation from it. Like sims_auth_memberships(), this narrow
-- SECURITY DEFINER function returns only what the timer needs to decide
-- whether an organisation is due: no names, no people, no plan data.
-- The owner can read Organisation without a superuser (owner_lookup,
-- migration 20261219090000).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION sims_reminder_organisations()
RETURNS TABLE (
  organisation_id      uuid,
  timezone             text,
  reminder_day         integer,
  reminder_hour        integer,
  reminders_daily_on   date,
  reminders_weekly_on  date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT o.id, o.timezone, o."reminderDay", o."reminderHour",
         o."remindersDailyOn", o."remindersWeeklyOn"
  FROM "Organisation" o
  WHERE o.status = 'ACTIVE' AND o."remindersEnabled"
  ORDER BY o.id;
$$;

REVOKE ALL ON FUNCTION sims_reminder_organisations() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sims_app') THEN
    GRANT EXECUTE ON FUNCTION sims_reminder_organisations() TO sims_app;
  END IF;
END;
$$;
