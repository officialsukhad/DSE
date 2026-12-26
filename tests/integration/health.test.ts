import { createServer, type AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { errorResponseSchema } from "../../src/contracts/api";
import { healthResponseSchema } from "../../src/contracts/health";
import { withClient } from "../../scripts/db/bootstrap";
import { createTestDatabase, type TestDatabase } from "./test-database";

let database: TestDatabase;
const lines: string[] = [];

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database?.remove());

beforeEach(() => {
  lines.length = 0;
  for (const level of ["info", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((line: string) => void lines.push(line));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Starts the route afresh, as a new server would. */
async function serverWith(databaseUrl: string) {
  vi.stubEnv("APP_ENV", "test");
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
  vi.stubEnv("DATABASE_URL", databaseUrl);
  vi.resetModules();
  const { GET } = await import("../../src/app/api/v1/health/route");
  return () => GET(new Request("http://localhost:3000/api/v1/health"));
}

async function expectUnavailable(response: Response) {
  const text = await response.text();
  expect(response.status).toBe(503);
  expect(errorResponseSchema.parse(JSON.parse(text)).error.code).toBe("PROVIDER_UNAVAILABLE");
  const output = text + lines.join("\n");
  for (const detail of [database.runtime.password, "wrong-password", database.runtime.pathname.slice(1)]) {
    expect(output).not.toContain(detail);
  }
}

describe("GET /api/v1/health", () => {
  it("is ok while the database answers", async () => {
    const check = await serverWith(database.runtime.href);
    const response = await check();
    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toEqual({ status: "ok" });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("shares a few connections between many requests", async () => {
    const check = await serverWith(database.runtime.href);
    const responses = await Promise.all(Array.from({ length: 50 }, check));
    expect(responses.every(({ ok }) => ok)).toBe(true);
    const { rows } = await withClient(database.admin, (client) =>
      client.query("select count(*)::int as count from pg_stat_activity where datname = $1", [
        database.runtime.pathname.slice(1),
      ]),
    );
    expect(rows[0].count).toBeLessThanOrEqual(10); // At most 5 here, plus the previous test's.
  });

  it("recovers after the database drops every connection", async () => {
    const check = await serverWith(database.runtime.href);
    await check();
    const { rowCount: dropped } = await withClient(database.admin, (client) =>
      client.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = $1", [
        database.runtime.pathname.slice(1),
      ]),
    );
    // Earlier tests leave connections open, so wait until this server has noticed its own loss too.
    await vi.waitFor(() =>
      expect(lines.filter((line) => line.includes("database.connectionLost"))).toHaveLength(dropped!),
    );
    expect((await check()).status).toBe(200);
  });

  it("fails without a database setting", async () => {
    await expectUnavailable(await (await serverWith(""))());
  });

  it("fails with a wrong password, and logs only the reason's code", async () => {
    const url = new URL(database.runtime);
    url.password = "wrong-password";
    await expectUnavailable(await (await serverWith(url.href))());
    expect(lines.join()).toContain('"code":"28P01"');
  });

  it("fails when nothing listens", async () => {
    const url = new URL(database.runtime);
    url.port = "1";
    await expectUnavailable(await (await serverWith(url.href))());
    expect(lines.join()).toContain('"code":"ECONNREFUSED"');
  });

  it("fails within a few seconds when the database accepts the connection but never answers", async () => {
    const silent = createServer(() => {}).listen(0, "127.0.0.1");
    await new Promise((resolve) => silent.once("listening", resolve));
    const url = new URL(database.runtime);
    url.hostname = "127.0.0.1";
    url.port = String((silent.address() as AddressInfo).port);
    const started = performance.now();
    await expectUnavailable(await (await serverWith(url.href))());
    expect(performance.now() - started).toBeLessThan(4000);
    silent.close();
  });
});
