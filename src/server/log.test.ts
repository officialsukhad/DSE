import { trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { log, type LogFields } from "./log";

const secret = "chan.tai.man@example.com";
const lines: string[] = [];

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

function lineFor(error: unknown) {
  log("error", "test.failed", {}, error);
  expect(lines).toHaveLength(1);
  return lines[0]!;
}

describe("safe logs", () => {
  it("writes one line of JSON with the environment and release", () => {
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("RELEASE_SHA", "452976f");
    log("info", "request.finished", { requestId: "req_example", route: "GET /x", status: 200, durationMs: 3 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain("\n");
    expect(JSON.parse(lines[0]!)).toEqual({
      time: expect.stringMatching(/^\d{4}-.*Z$/),
      level: "info",
      event: "request.finished",
      environment: "test",
      release: "452976f",
      requestId: "req_example",
      route: "GET /x",
      status: 200,
      durationMs: 3,
    });
  });

  it("carries the trace ID of the request it belongs to", () => {
    const traceId = "0af7651916cd43dd8448eb211c80319c";
    const span = trace.wrapSpanContext({ traceId, spanId: "b7ad6b7169203331", traceFlags: 1 });
    vi.spyOn(trace, "getActiveSpan").mockReturnValue(span);
    log("info", "request.finished");
    expect(JSON.parse(lines[0]!).traceId).toBe(traceId);
  });

  it("drops fields that are not on the list", () => {
    const wide = { status: 200, email: secret, body: { name: secret } } as LogFields;
    log("info", "test.finished", wide);
    expect(lines[0]).toContain('"status":200');
    expect(lines[0]).not.toContain(secret);
  });

  it("keeps an error's kind, code and place, but not its message", () => {
    const cause = Object.assign(new Error(`Key (email)=(${secret}) already exists.`), {
      code: "23505",
      detail: secret,
    });
    const line = lineFor(new Error(`Could not save\n${secret}\n    at ${secret}`, { cause }));
    expect(line).not.toContain(secret);
    const { error } = JSON.parse(line);
    expect(error.stack[0]).toMatch(/^at .*log\.test\.ts/);
    expect(error.cause.code).toBe("23505");
  });

  it.each([
    ["a message changed later", () => Object.assign(new Error(secret), { message: "changed" })],
    ["a message emptied later", () => Object.assign(new Error(`a\n${secret}`), { message: "" })],
    ["a name that holds data", () => Object.assign(new Error("x"), { name: secret })],
    ["a code that holds data", () => Object.assign(new Error("x"), { code: secret })],
    ["a thrown string", () => secret],
    ["a thrown object", () => ({ message: secret })],
  ])("hides %s", (_, make) => {
    expect(lineFor(make())).not.toContain(secret);
  });

  it("survives an error that causes itself", () => {
    const error = new Error("loop");
    error.cause = error;
    expect(() => lineFor(error)).not.toThrow();
  });
});
