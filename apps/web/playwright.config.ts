import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

/**
 * Smoke tests against a running instance with some crawled data (`pnpm worker seed …`).
 * Reuses a server on :3000 if one is up, otherwise starts `next dev`.
 * Uses the locally installed Chrome by default; set E2E_BROWSER_CHANNEL="" to use Playwright's
 * bundled Chromium instead (`pnpm exec playwright install chromium`).
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    // Empty E2E_BROWSER_CHANNEL = bundled Chromium.
    channel:
      process.env.E2E_BROWSER_CHANNEL === undefined ? "chrome" : process.env.E2E_BROWSER_CHANNEL || undefined,
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "pnpm dev", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
