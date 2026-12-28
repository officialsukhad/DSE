import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { firstSubjects } from "../../../src/components/planning/first-subjects";

it("are those that the database starts with, in the same order", () => {
  const migration = readFileSync("supabase/migrations/20261226200000_publishing_tables.sql", "utf8");
  const rows = [...migration.matchAll(/^ {4}\('([a-z0-9-]+)', '([^']+)', '([^']+)', \d+\)/gm)].map(([, key, en, zh]) => ({ key, name: { en, "zh-HK": zh } }));
  expect(rows.length).toBeGreaterThan(0);
  expect(firstSubjects).toEqual(rows);
});
