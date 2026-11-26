import { defineConfig, devices } from "@playwright/test";

import {
  ADMIN_EMAIL,
  BASE_URL,
  DATABASE_URL,
  E2E_PORT,
  OUTBOX_DIR,
  TM_API_PORT,
  UPLOADS_DIR,
} from "./e2e/helpers/env";

/**
 * End-to-end tests (e2e/): `bun run test:e2e`. See README.md, "End-to-end tests".
 *
 * The server is a production build on its own port and database (e2e/serve.sh), so it runs
 * beside `bun run dev` on :3000 without touching it. Tests make their own users and courses with
 * unique names, so they don't depend on each other or on order.
 */
const launchOptions = {
  // Media may start without a user gesture (the tests click Play anyway). Headless Chromium plays
  // the H.264 MP4 in public/videos.
  args: ["--autoplay-policy=no-user-gesture-required"],
};

export default defineConfig({
  testDir: "./e2e",
  // Not *.spec.ts: `bun test` (the unit tests) would pick those up, as it does *.test.ts.
  testMatch: /.*\.e2e\.ts$/,
  outputDir: "./test-results",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Two at a time: the learner journeys spend most of their time watching a 10-second video.
  workers: 2,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    actionTimeout: 15_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], launchOptions },
    },
    {
      // The learner journey again at phone size (the app is designed for 375px first).
      name: "phone",
      testMatch: /learner\.e2e\.ts$/,
      use: { ...devices["Pixel 7"], launchOptions },
    },
  ],
  webServer: [
    {
      command: "bun e2e/tm-api-stub.ts",
      url: `http://127.0.0.1:${TM_API_PORT}/health`,
      env: { E2E_TM_API_PORT: TM_API_PORT },
      reuseExistingServer: !!process.env.E2E_REUSE_SERVER,
      timeout: 10_000,
    },
    {
      command: "bash ./e2e/serve.sh",
      url: `${BASE_URL}/api/health`,
      // A fresh server (and database) for every run, unless E2E_REUSE_SERVER=1 while iterating.
      reuseExistingServer: !!process.env.E2E_REUSE_SERVER,
      // Includes `next build`.
      timeout: 300_000,
      stdout: process.env.E2E_SERVER_LOG ? "pipe" : "ignore",
      stderr: "pipe",
      env: {
        E2E_PORT,
        DATABASE_URL,
        AUTH_URL: BASE_URL,
        AUTH_SECRET: "e2e-only-secret-not-for-production-use-0123456789",
        ADMIN_EMAILS: ADMIN_EMAIL,
        // No SMTP (an empty value also stops a local .env supplying one): emails go to the outbox.
        EMAIL_SERVER: "",
        EMAIL_OUTBOX_DIR: OUTBOX_DIR,
        TLI_E2E: "1",
        TM_API_URL: `http://127.0.0.1:${TM_API_PORT}`,
        UPLOADS_DIR,
        CRON_SECRET: "",
      },
    },
  ],
});
