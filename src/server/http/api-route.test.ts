import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { errorResponseSchema, requestIdSchema } from "../../contracts/api";
import { ApiError } from "./api-error";
import { apiRoute } from "./api-route";

const secret = "select * from learners";
const request = new Request("http://localhost/api/v1/example?email=chan@example.com", {
  headers: { "X-Request-Id": "req_from_outside" },
});
const info = vi.spyOn(console, "info");
const error = vi.spyOn(console, "error");

beforeEach(() => {
  info.mockReset().mockImplementation(() => {});
  error.mockReset().mockImplementation(() => {});
});
afterEach(() => expect(info.mock.calls.length + error.mock.calls.length).toBe(1));

const failing = (failure: unknown) =>
  apiRoute("GET /api/v1/example", async () => {
    throw failure;
  })(request);

describe("API routes", () => {
  it("adds a request ID, keeps the reply private and logs the pattern, not the address", async () => {
    const response = await apiRoute("GET /api/v1/example", async () => Response.json({}))(request);
    const id = response.headers.get("X-Request-Id");
    expect(requestIdSchema.safeParse(id).success).toBe(true);
    expect(id).not.toBe("req_from_outside");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const line = info.mock.calls[0]![0];
    expect(JSON.parse(line)).toMatchObject({ requestId: id, route: "GET /api/v1/example", status: 200 });
    expect(line).not.toContain("chan@example.com");
  });

  it("keeps a cache rule that the handler chose", async () => {
    const headers = { "Cache-Control": "public, max-age=60" };
    const response = await apiRoute("GET /api/v1/example", async () => Response.json({}, { headers }))(request);
    expect(response.headers.get("Cache-Control")).toBe(headers["Cache-Control"]);
  });

  it("can send a redirect", async () => {
    const target = "http://localhost/en";
    const response = await apiRoute("GET /api/v1/example", async () => Response.redirect(target, 303))(request);
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(target);
    expect(response.headers.has("X-Request-Id")).toBe(true);
  });

  it("turns an unexpected failure into INTERNAL and shows no detail", async () => {
    const response = await failing(new Error(secret));
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(errorResponseSchema.parse(JSON.parse(text)).error).toMatchObject({
      code: "INTERNAL",
      requestId: response.headers.get("X-Request-Id"),
    });
    expect(text + error.mock.calls[0]![0]).not.toContain(secret);
  });

  it("sends an agreed refusal with its fields, logged as a normal request", async () => {
    const fields = [{ path: "phone", code: "REQUIRED" as const }];
    const response = await failing(new ApiError("VALIDATION_FAILED", { fields }));
    expect(response.status).toBe(422);
    expect(errorResponseSchema.parse(await response.json()).error.fields).toEqual(fields);
    expect(info).toHaveBeenCalledOnce();
  });

  it("reports a database that cannot be reached as unavailable", async () => {
    const refused = Object.assign(new Error(secret), { code: "ECONNREFUSED" });
    const response = await failing(new Error("A library hid the reason", { cause: refused }));
    expect(errorResponseSchema.parse(await response.json()).error.code).toBe("PROVIDER_UNAVAILABLE");
  });

  it("says when to retry", async () => {
    const response = await failing(new ApiError("RATE_LIMITED", { retryAfterSeconds: 30 }));
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(errorResponseSchema.parse(await response.json()).error.retryAfterSeconds).toBe(30);
  });
});
