import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it, vi } from "vitest";

// The first check loads all the rules, which takes long on a busy computer.
vi.setConfig({ testTimeout: 60_000 });

const eslint = new ESLint();

async function isRefused(filePath: string, target: string): Promise<boolean> {
  const [result] = await eslint.lintText(`import { value } from "${target}";\nexport const copy = value;\n`, {
    filePath,
  });
  return result?.messages.some((message) => message.ruleId === "no-restricted-imports") ?? false;
}

describe("server boundary", () => {
  it.each([
    ["src/components/example.tsx", "@/server/env"],
    ["src/components/forms/example.tsx", "../../server/env"],
    ["src/i18n/example.ts", "../server/env"],
    ["src/contracts/example.ts", "@/server"],
  ])("lint refuses %s importing %s", async (file, target) => {
    expect(await isRefused(file, target)).toBe(true);
  });

  it.each([
    ["src/components/example.tsx", "next/server"],
    ["src/components/example.tsx", "../i18n/locales"],
    ["src/app/api/example/route.ts", "@/server/env"],
  ])("lint allows %s importing %s", async (file, target) => {
    expect(await isRefused(file, target)).toBe(false);
  });

  it("marks every server module as server-only, so the build refuses it in browser code", () => {
    const modules = readdirSync("src/server", { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
    );
    expect(modules).not.toHaveLength(0);
    const unmarked = modules.filter(
      (file) => !readFileSync(join("src/server", file), "utf8").includes('import "server-only";'),
    );
    expect(unmarked).toEqual([]);
  });
});
