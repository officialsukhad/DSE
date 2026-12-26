import { defineConfig } from "vitest/config";
import integration from "./vitest.integration.config.ts";

/** Runs the built site against its own database. Run `pnpm run build` first. */
export default defineConfig({
  ...integration,
  test: { ...integration.test, include: ["tests/built/**/*.test.ts"], setupFiles: [] },
});
