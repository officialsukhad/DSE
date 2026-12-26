import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    // Code that can reach the browser. `server-only` also stops client pages in src/app at build time.
    files: ["src/components/**", "src/i18n/**", "src/contracts/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(@/|(\\.\\.?/)+(src/)?)server(/|$)",
              message: "Browser code cannot import src/server.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", ".open-next/**", ".wrangler/**", "next-env.d.ts", "docs/**", "playwright-report/**", "test-results/**"]),
]);
