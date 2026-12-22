-- Who may create projects (ADR-047): roles the Strategy Office ticks.
-- The Strategy Office and administrators always may.
ALTER TABLE "Organisation"
  ADD COLUMN IF NOT EXISTS "projectCreatorRoles" "Role"[] NOT NULL DEFAULT ARRAY['STRATEGY_OFFICE', 'SYSTEM_ADMIN']::"Role"[];
