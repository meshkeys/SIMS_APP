-- =====================================================================
-- Sign-in lookups on managed databases (Render, Neon, RDS, Cloud SQL…).
--
-- sims_auth_memberships() and sims_invitation_by_token_hash() are
-- SECURITY DEFINER: they run as the table owner. Locally the owner is a
-- superuser and skips row-level security, but managed Postgres services
-- give no superuser and no BYPASSRLS. There, FORCE ROW LEVEL SECURITY
-- hides every row from the owner too, and sign-in would find no workspace.
--
-- This lets the owner role (whoever runs migrations) READ the three
-- tables those functions join. It adds nothing the owner could not do
-- already: it owns the tables and can switch row-level security off.
-- The app role (sims_app) is a different role, so its view is unchanged.
-- Writes by the owner still need app.current_org, as before.
-- =====================================================================

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Membership', 'Organisation', 'Invitation'] LOOP
    EXECUTE format(
      'CREATE POLICY owner_lookup ON %I FOR SELECT TO %I USING (true)',
      t, current_user
    );
  END LOOP;
END;
$$;
