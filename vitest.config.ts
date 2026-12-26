import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path("./src"),
      // The real package throws outside the Next.js server build.
      "server-only": path("./node_modules/server-only/empty.js"),
    },
  },
  test: { include: ["src/**/*.test.ts", "tests/unit/**/*.test.ts"] },
});
