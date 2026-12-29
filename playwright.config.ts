/**
 * Browser end-to-end tests (chapter 8.6, ADR-081): the built web app and
 * API, started on their own ports against the test database loaded with
 * the demo organisation, driven in Chrome.
 *
 *   npm run test:browser          builds everything, then runs e2e/*.spec.ts
 *
 * Never against your own dev servers (3000 and 5173) or the live system.
 */
import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

config({ path: ".env", quiet: true });

const API_PORT = 3200;
const WEB_PORT = 4200;
const WEB = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: "e2e",
  // The tests share one demo organisation: one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL: WEB,
    // The installed Chrome: nothing to download.
    ...devices["Desktop Chrome"],
    channel: "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      // Migrate and seed first, so the API starts on fresh demo data.
      command: "node ../../e2e/prepare-db.mjs && node dist/main.js",
      cwd: "apps/server",
      url: `http://localhost:${API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: "ignore",
      stderr: "pipe",
      env: {
        ...(process.env as Record<string, string>),
        NODE_ENV: "development",
        PORT: String(API_PORT),
        DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
        APP_URL: WEB,
        CORS_ORIGINS: WEB,
        // Every test signs in, often as several people.
        RATE_LIMIT_PER_MINUTE: "100000",
        RATE_LIMIT_AUTH_PER_MINUTE: "100000",
        JOBS_DRIVER: "inline",
        SMTP_HOST: "localhost",
        SMTP_PORT: "1025",
      },
    },
    {
      command: `npx vite preview --port ${WEB_PORT} --strictPort`,
      cwd: "apps/client",
      url: WEB,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...(process.env as Record<string, string>),
        SIMS_API_URL: `http://localhost:${API_PORT}`,
      },
    },
  ],
});
