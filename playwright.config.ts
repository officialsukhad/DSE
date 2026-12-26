import { defineConfig, devices } from "@playwright/test";

const port = 3100;
const origin = `http://localhost:${port}`;
const galleryPort = 3101;

/** Serves `e2e/gallery`, which shows the shared controls without adding a page to the app. */
export const galleryOrigin = `http://localhost:${galleryPort}`;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { baseURL: origin },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Tests the production build, so run `pnpm run build` first.
  webServer: [
    {
      command: `pnpm run start --port ${port}`,
      url: origin,
      env: { APP_ENV: "test", APP_ORIGIN: origin },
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
