// Production start (the Docker image's command):
//   1. prepare the database: create the least-privileged app role, sims_app;
//   2. apply migrations, as the table owner;
//   3. start the API, connected as sims_app so row-level security applies.
//
// Needs DATABASE_ADMIN_URL (the owner's connection, e.g. Render's) and
// APP_DB_PASSWORD (any long random value; the app role gets it). The app's own
// DATABASE_URL is built from those two unless it is set. Without
// DATABASE_ADMIN_URL the first two steps are skipped (database managed
// elsewhere) and DATABASE_URL is required.
//
// Plain JavaScript on purpose: it runs before anything is compiled or loaded.
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

/** Fixed: the migrations grant and revoke rights by this name. */
const APP_ROLE = 'sims_app';
const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const env = process.env;
const log = (message) => console.log(`[start] ${message}`);

function fail(message) {
  console.error(`[start] ${message}`);
  process.exit(1);
}

/** Public address: set it, or take the one Render gives the service. */
function publicDefaults() {
  const renderUrl =
    env.RENDER_EXTERNAL_URL ??
    (env.RENDER_EXTERNAL_HOSTNAME
      ? `https://${env.RENDER_EXTERNAL_HOSTNAME}`
      : undefined);
  if (!env.APP_URL && renderUrl) env.APP_URL = renderUrl;
  if (!env.CORS_ORIGINS && env.APP_URL) env.CORS_ORIGINS = env.APP_URL;
}

/**
 * Creates (or updates) sims_app and its rights. Safe to run on every start.
 * New tables get their rights from the default privileges set here, as
 * migrations create them.
 */
async function prepareDatabase(adminUrl, password) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const owner = (
      await client.query(
        'SELECT current_user AS name, rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user',
      )
    ).rows[0];
    log(
      `database owner: ${owner.name}${owner.bypass ? ' (bypasses row-level security)' : ''}`,
    );

    const exists =
      (
        await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [
          APP_ROLE,
        ])
      ).rowCount > 0;
    const secret = client.escapeLiteral(password);
    if (!exists) {
      await client.query(
        `CREATE ROLE ${APP_ROLE} LOGIN PASSWORD ${secret} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`,
      );
      log(`created the app role ${APP_ROLE}`);
    } else {
      try {
        await client.query(`ALTER ROLE ${APP_ROLE} PASSWORD ${secret}`);
      } catch (error) {
        // A role made by someone else: keep its password, which must then
        // match APP_DB_PASSWORD (or set DATABASE_URL yourself).
        if (error.code !== '42501') throw error;
        log(`kept the existing password of ${APP_ROLE} (not ours to change)`);
      }
    }

    const db = client.escapeIdentifier(
      (await client.query('SELECT current_database() AS name')).rows[0].name,
    );
    await client.query(`GRANT CONNECT ON DATABASE ${db} TO ${APP_ROLE}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${APP_ROLE}`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${APP_ROLE}`,
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${APP_ROLE}`,
    );

    // A database migrated before the role existed: grant on what is there,
    // then put back the hardening the migrations apply.
    const migrated =
      (
        await client.query(
          "SELECT to_regclass('public._prisma_migrations') AS t",
        )
      ).rows[0].t !== null;
    if (!exists && migrated) {
      log('database already has tables: granting on them');
      await client.query(`
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE};
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE};
        REVOKE UPDATE, DELETE, TRUNCATE ON "AuditEvent" FROM ${APP_ROLE};
        REVOKE ALL ON "_prisma_migrations" FROM ${APP_ROLE};
        GRANT EXECUTE ON FUNCTION sims_auth_memberships(uuid) TO ${APP_ROLE};
        GRANT EXECUTE ON FUNCTION sims_invitation_by_token_hash(text) TO ${APP_ROLE};
      `);
    }
  } finally {
    await client.end();
  }
}

/**
 * Migrations that once failed on a database whose owner is not a superuser,
 * and have since been fixed. Prisma refuses to go on while a failed one is
 * recorded (P3009), so a recorded failure of one of these is marked rolled
 * back (as `prisma migrate resolve --rolled-back` would) and it runs again.
 * Prisma does not wrap a migration in a transaction, so each one listed here
 * is written to run again safely over whatever its failed run left behind.
 */
const FIXED_AFTER_FAILING = ['20261221090000_four_setup_steps'];

async function retryFixedMigrations(adminUrl) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const table = (
      await client.query("SELECT to_regclass('public._prisma_migrations') AS t")
    ).rows[0].t;
    if (table === null) return;
    const { rows } = await client.query(
      `UPDATE "_prisma_migrations" SET "rolled_back_at" = now()
       WHERE "migration_name" = ANY($1)
         AND "finished_at" IS NULL AND "rolled_back_at" IS NULL
       RETURNING "migration_name"`,
      [FIXED_AFTER_FAILING],
    );
    for (const row of rows) {
      log(`retrying ${row.migration_name}, which failed before it was fixed`);
    }
  } finally {
    await client.end();
  }
}

function migrate() {
  log('applying migrations');
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: serverDir,
    stdio: 'inherit',
    env,
  });
}

/** The app role's connection: the owner's address with sims_app's login. */
function appUrl(adminUrl, password) {
  const url = new URL(adminUrl);
  url.username = APP_ROLE;
  url.password = password;
  return url.toString();
}

publicDefaults();
const adminUrl = env.DATABASE_ADMIN_URL;
if (adminUrl) {
  const password = env.APP_DB_PASSWORD;
  if (!password && !env.DATABASE_URL) {
    fail('set APP_DB_PASSWORD (a long random value) or DATABASE_URL');
  }
  if (password) {
    if (password.length < 16) fail('APP_DB_PASSWORD must be 16+ characters');
    await prepareDatabase(adminUrl, password);
    env.DATABASE_URL ??= appUrl(adminUrl, password);
  }
  await retryFixedMigrations(adminUrl);
  migrate();
} else {
  log('no DATABASE_ADMIN_URL: skipping database preparation and migrations');
  if (!env.DATABASE_URL) fail('set DATABASE_ADMIN_URL or DATABASE_URL');
}

log('starting the API');
await import(pathToFileURL(resolve(serverDir, 'dist/main.js')).href);
