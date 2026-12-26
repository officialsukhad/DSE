import { defineConfig, devices } from "@playwright/test";

const port = 3100;
const origin = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { baseURL: origin },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Tests the production build, so run `pnpm run build` first.
  webServer: {
    command: `pnpm run start --port ${port}`,
    url: origin,
    env: { APP_ENV: "test", APP_ORIGIN: origin },
    reuseExistingServer: false,
  },
});
