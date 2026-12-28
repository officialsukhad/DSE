import { defineConfig } from "vitest/config";
import integration from "./vitest.integration.config.ts";

/** Runs two servers of the built site under the agreed load. Run `pnpm run build` first. `LOAD_MINUTES=1` is a short trial. */
export default defineConfig({ ...integration, test: { ...integration.test, include: ["tests/load/**/*.test.ts"], testTimeout: 30 * 60_000, hookTimeout: 5 * 60_000 } });
