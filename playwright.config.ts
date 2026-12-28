import { defineConfig, devices } from "@playwright/test";

/** `E2E_PORT` moves all three servers, so that two copies of the repository can test at the same time. */
const port = Number(process.env.E2E_PORT ?? 3100);
const origin = `http://localhost:${port}`;
const galleryPort = port + 1;
const pagesPort = port + 2;
const pagesOrigin = `http://localhost:${pagesPort}`;
const chrome = devices["Desktop Chrome"];

/** Serves `e2e/gallery`, which shows the shared controls without adding a page to the app. */
export const galleryOrigin = `http://localhost:${galleryPort}`;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  // Once in some thousand tests, the page of one test stands still in the check. The cause is not known.
  // A test that passes only the second time is listed as "flaky" at the end. Look at every one of those.
  retries: process.env.CI ? 1 : 0,
  // On GitHub, the page of the run also names the tests that failed or were "flaky".
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { baseURL: origin },
  projects: [
    // Whole journeys, with several people in each. One needed 28 of the usual 30 seconds on the check server.
    { name: "real", testMatch: "*-real.spec.ts", timeout: 90_000, use: { ...chrome } },
    // These answer the browser's requests themselves. A server with a database would look for the same course and find none.
    { name: "pages", testIgnore: "*-real.spec.ts", use: { ...chrome, baseURL: pagesOrigin } },
  ],
  // Tests the production build, so run `pnpm run build` first.
  webServer: [
    {
      command: `pnpm run start --port ${port}`,
      url: origin,
      // The AI is a stand-in that makes everything up. A Super admin still has to turn it on. The old shop is made up too.
      env: { APP_ENV: "test", APP_ORIGIN: origin, AI_ALLOWED: "true", AI_PROVIDER: "simulated", GIFTS: "true", GROUP_PLACES: "true", SCHOOL_LICENCES: "true", SHOPIFY_STORE: "made-up.myshopify.com" },
      reuseExistingServer: false,
    },
    {
      command: `pnpm run start --port ${pagesPort}`,
      url: pagesOrigin,
      env: { APP_ENV: "test", APP_ORIGIN: pagesOrigin, DATABASE_URL: "", AUTH_DATABASE_URL: "" },
      reuseExistingServer: false,
    },
    {
      command: `pnpm exec vite e2e/gallery --port ${galleryPort} --strictPort`,
      url: galleryOrigin,
      reuseExistingServer: false,
      // Lets Vite clear its lock file, so the next run can start straight away.
      gracefulShutdown: { signal: "SIGTERM", timeout: 2000 },
    },
  ],
});
