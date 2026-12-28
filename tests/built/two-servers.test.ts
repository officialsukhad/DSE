import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { migrate } from "../../scripts/db/migrate";
import { password, registration } from "../integration/browser";
import { createTestDatabase, type TestDatabase } from "../integration/test-database";
import { waitForCode } from "../support/simulated-messages";
import { loginsOf, startSite, type Site } from "./site";

/** Two servers that know nothing of each other but the database, as they would be online. */
const ports = [3112, 3113] as const;
const origin = `http://localhost:${ports[0]}`;
let database: TestDatabase;
let messages: string;
const sites: Site[] = [];
let cookie: string;
let setCookie: string;

beforeAll(async () => {
  database = await createTestDatabase();
  await migrate(database.migration);
  messages = mkdtempSync(join(tmpdir(), "dse-messages-"));
  sites.push(...(await Promise.all(ports.map((port) => startSite(port, { ...loginsOf(database), APP_ORIGIN: origin, SIMULATED_MESSAGES_DIR: messages })))));
  const { challengeId } = (await (await send(0, "POST", "/auth/register", registration("two@example.invalid"))).json()) as { challengeId: string };
  const confirmed = await send(1, "POST", "/auth/register/confirm", { challengeId, code: await waitForCode(messages, "two@example.invalid") });
  setCookie = confirmed.headers.getSetCookie()[0]!;
  cookie = setCookie.split(";")[0]!;
});
afterAll(async () => {
  for (const site of sites) await site.stop();
  if (messages) rmSync(messages, { recursive: true, force: true });
  await database?.remove();
});

const send = (to: 0 | 1, method: string, path: string, body?: object, headers: Record<string, string> = {}) =>
  fetch(`${sites[to]!.address}/api/v1${path}`, { method, body: body && JSON.stringify(body), headers: { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": randomUUID(), ...headers } });
const codeOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;
const viewer = async (to: 0 | 1) => ((await (await send(to, "GET", "/viewer", undefined, { Cookie: cookie })).json()) as { viewer: unknown }).viewer;

it("keep one session, hidden from scripts, that ends everywhere at once", async () => {
  expect(setCookie).toContain("HttpOnly");
  expect(setCookie).toContain("SameSite=Lax");
  expect(setCookie).not.toMatch(/Domain=/i);
  expect(await viewer(0)).not.toBeNull();
  expect(await viewer(1)).not.toBeNull();
  expect((await send(0, "POST", "/auth/sign-out", undefined, { Cookie: cookie })).status).toBe(204);
  expect(await viewer(1)).toBeNull();
});

it("refuse a change that another site asks for", async () => {
  for (const headers of [{ Origin: "https://other.example.invalid" }, { Origin: "null" }, { Origin: "http://localhost:3999" }] as Record<string, string>[]) {
    expect(await codeOf(await send(1, "POST", "/auth/sign-in", { email: "two@example.invalid", password }, headers))).toBe("ACTION_FORBIDDEN");
  }
});

it("count wrong passwords together", async () => {
  const guess = (to: 0 | 1) => send(to, "POST", "/auth/sign-in", { email: "two@example.invalid", password: "not the right password" });
  const first: string[] = [];
  for (let count = 0; count < 10; count += 1) first.push(await codeOf(await guess((count % 2) as 0 | 1)));
  expect(new Set(first)).toEqual(new Set(["SIGN_IN_FAILED"]));
  for (const to of [0, 1] as const) expect(await codeOf(await guess(to))).toBe("RATE_LIMITED");
});

it("write nothing secret or personal to their logs", () => {
  const output = sites.map((site) => site.output()).join("");
  expect(output).toContain("/api/v1/auth/sign-in");
  for (const hidden of [password, "not the right password", "two@example.invalid", "+85200000000", "Tai Man", "dse_session", "made-up-secret", "postgres://"]) expect(output, hidden).not.toContain(hidden);
});
