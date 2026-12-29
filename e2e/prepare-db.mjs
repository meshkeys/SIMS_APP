#!/usr/bin/env node
/**
 * Brings the test database up to the latest migration and loads the demo
 * organisation, before the browser tests' API starts (playwright.config.ts).
 * Run from apps/server. Refuses any database whose name does not end in
 * "_test", so it can never touch development or live data.
 */
import { execSync } from "node:child_process";
import { config } from "dotenv";

config({ path: "../../.env", quiet: true });

const admin = process.env.TEST_DATABASE_ADMIN_URL;
const app = process.env.TEST_DATABASE_URL;
for (const [name, url] of [
  ["TEST_DATABASE_ADMIN_URL", admin],
  ["TEST_DATABASE_URL", app],
]) {
  if (!url) throw new Error(`${name} is not set (see .env.example).`);
  if (!new URL(url).pathname.slice(1).endsWith("_test"))
    throw new Error(`${name} must point at a database ending in "_test".`);
}

// Migrations and the seed connect as the table owner.
const env = { ...process.env, DATABASE_ADMIN_URL: admin, DATABASE_URL: app };
execSync("npx prisma migrate deploy", { stdio: "inherit", env });
execSync("npx tsx prisma/seed/run.ts", { stdio: "inherit", env });
