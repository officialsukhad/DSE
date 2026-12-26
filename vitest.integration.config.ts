import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { defineConfig } from "vitest/config";
import unit from "./vitest.config.ts";

for (const file of [".env.local", ".env.database.local"]) if (existsSync(file)) loadEnvFile(file);

/** Needs a local Postgres. Each test file creates its own database and removes it. */
export default defineConfig({
  resolve: unit.resolve,
  test: {
    include: ["tests/integration/**/*.test.ts"],
    fileParallelism: false, // The roles belong to the whole server, so two files cannot set them at once.
  },
});
