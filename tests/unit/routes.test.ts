import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { expect, it } from "vitest";
import { whoMayAsk } from "../support/who-may-ask";

/** Read from the files themselves, so that nobody can add a request without saying who may ask for it. */
const folder = join(import.meta.dirname, "../../src/app/api/v1");
const found = readdirSync(folder, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith("route.ts"))
  .flatMap((name) => {
    const path = `/${name.split(sep).slice(0, -1).join("/")}`;
    const text = readFileSync(join(folder, name), "utf8");
    const exported = [...text.matchAll(/^export (?:const|(?:async )?function) (GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b/gm)];
    // Another way to export one would not be seen here.
    expect(text.match(/^export /gm)?.length, name).toBe(exported.length);
    return exported.map(({ 1: method = "", index }) => ({ address: `${method} ${path}`, start: text.slice(index, index + 200).replace(/\s+/g, "") }));
  });

/** One list may call it `[id]` and the folder `[courseId]`. */
const plain = (address: string) => address.replace(/\[\w+\]/g, "[]");

it("says for every request who may ask for it", () => {
  const asked = found.map(({ address }) => address).filter((address) => !address.includes(" /auth/"));
  expect(asked.length).toBeGreaterThan(200);
  expect(whoMayAsk.flatMap(({ addresses }) => addresses).map(plain).sort()).toEqual(asked.map(plain).sort());
});

it("gives every handler its own address, because the read-only list and the logs go by it", () => {
  expect(found.filter(({ address, start }) => !start.includes(`=apiRoute("${address.replace(" /", "/api/v1/")}"`)).map(({ address }) => address)).toEqual([]);
});
