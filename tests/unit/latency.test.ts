import { describe, expect, it } from "vitest";
import { summarise } from "../../scripts/latency/summary";

const line = (durationMs: number, change: object = {}) =>
  JSON.stringify({
    event: "request.finished",
    environment: "staging",
    release: "9297e45",
    route: "GET /api/v1/health",
    status: 200,
    durationMs,
    ...change,
  });

describe("latency summary", () => {
  it("finds the time that 95 of 100 requests stay within", () => {
    const lines = Array.from({ length: 100 }, (_, index) => line(100 - index));
    expect(summarise(lines)).toEqual([
      { environment: "staging", release: "9297e45", route: "GET /api/v1/health", requests: 100, failed: 0, p95: 95, enough: "yes" },
    ]);
  });

  it("keeps routes, environments and releases apart, slowest first", () => {
    const rows = summarise([line(5), line(9, { release: "45247b0" }), line(7, { route: "GET /x" }), line(1, { environment: "test" })]);
    expect(rows.map(({ p95 }) => p95)).toEqual([9, 7, 5, 1]);
  });

  it("counts failures and says when there are too few requests", () => {
    const rows = summarise([line(5), line(9, { event: "request.failed", status: 503 })]);
    expect(rows).toMatchObject([{ requests: 2, failed: 1, p95: 9, enough: "too few" }]);
  });

  it("skips everything that is not an API request", () => {
    expect(summarise(["", "Ready in 104ms", "null", "3", line(5, { event: "database.connectionLost" })])).toEqual([]);
  });
});
