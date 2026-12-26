import { setTimeout as wait } from "node:timers/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Browser, startServer, type Address, type TestServer } from "./browser";

let server: TestServer;

beforeAll(async () => {
  server = await startServer();
});
afterAll(() => server?.stop());

it.each<["database" | "signInPool", Address, string]>([
  ["signInPool", "GET /auth/availability", ""],
  ["database", "GET /pages", "?locale=en"],
])("waits for a busy connection of %s, and then answers", async (name, address, query) => {
  const pool = (await import("../../src/server/database/pool"))[name]();
  const held = await Promise.all(Array.from({ length: pool.options.max }, () => pool.connect()));
  let isAnswered = false;
  const reply = new Browser().send(address, undefined, { query }).finally(() => (isAnswered = true));
  // Longer than the 2 seconds that once made a slow computer answer 503.
  await wait(2500);
  const wasWaiting = !isAnswered;
  held.forEach((client) => client.release());
  expect((await reply).status).toBe(200);
  expect(wasWaiting).toBe(true);
});
