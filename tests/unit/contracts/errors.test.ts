import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  errorResponseSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  pageSchema,
  readErrorResponse,
} from "../../../src/contracts/api";
import { errorCodes, errorDefinitions, fieldWordingKeys, isRetryable } from "../../../src/contracts/errors";
import { healthResponseSchema } from "../../../src/contracts/health";
import { locales } from "../../../src/i18n/locales";
import { messages } from "../../../src/i18n/messages";

const lookUp = (wording: unknown, key: string) =>
  key.split(".").reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], wording);

const example = {
  code: "VALIDATION_FAILED",
  requestId: "req_example",
  retryable: false,
  retryAfterSeconds: null,
  fields: [{ path: "phone", code: "INVALID_FORMAT" }],
};
const accepts = (change: object) => errorResponseSchema.safeParse({ error: { ...example, ...change } }).success;

describe("error codes", () => {
  it.each(errorCodes)("%s has its own wording in both languages", (code) => {
    const { wordingKey } = errorDefinitions[code];
    expect(errorCodes.filter((other) => errorDefinitions[other].wordingKey === wordingKey)).toEqual([code]);
    for (const locale of locales) {
      expect(lookUp(messages[locale], wordingKey)).toMatchObject({
        title: expect.any(String),
        message: expect.any(String),
      });
    }
  });

  it("has wording for every field code", () => {
    for (const key of Object.values(fieldWordingKeys)) {
      for (const locale of locales) expect(lookUp(messages[locale], key)).toEqual(expect.any(String));
    }
  });

  it("has its own wording for a wrong password where no email was asked for", () => {
    for (const locale of locales) expect(messages[locale].error.passwordIncorrect.title).toEqual(expect.any(String));
  });

  it("lets only these be repeated unchanged", () => {
    expect(errorCodes.filter(isRetryable).sort()).toEqual([
      "INTERNAL",
      "PROVIDER_UNAVAILABLE",
      "RATE_LIMITED",
      "TIMEOUT",
    ]);
  });
});

describe("error response", () => {
  it("accepts the example in the web proposal", () => {
    expect(accepts({})).toBe(true);
  });

  it.each([
    ["a stack trace", { stack: "Error: at query" }],
    ["wording", { message: "Not found" }],
    ["an unknown code", { code: "TEAPOT", fields: [] }],
    ["a retry flag that contradicts the code", { retryable: true }],
    ["a wait time on another code", { retryAfterSeconds: 5 }],
    ["fields on another code", { code: "NOT_FOUND" }],
    ["a length error without its limit", { fields: [{ path: "name", code: "TOO_LONG" }] }],
  ])("refuses %s", (_, change) => {
    expect(accepts(change)).toBe(false);
  });

  it("accepts a rate limit with a wait time", () => {
    expect(accepts({ code: "RATE_LIMITED", retryable: true, retryAfterSeconds: 30, fields: [] })).toBe(true);
  });
});

describe("reading an error in the web app", () => {
  it("returns a known error as sent", () => {
    expect(readErrorResponse({ error: example })).toEqual(example);
  });

  it("shows an unknown code as INTERNAL and keeps the request ID", () => {
    expect(readErrorResponse({ error: { ...example, code: "ADDED_LATER" } })).toEqual({
      code: "INTERNAL",
      requestId: "req_example",
      retryable: true,
      retryAfterSeconds: null,
      fields: [],
    });
  });

  it.each([undefined, null, "<html>Bad gateway</html>", { error: "no" }])("survives %j", (body) => {
    expect(readErrorResponse(body)).toMatchObject({ code: "INTERNAL", requestId: null });
  });
});

describe("lists, repeated writes and health", () => {
  it("reads list options from an address and limits their size", () => {
    expect(pageQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(pageQuerySchema.parse({ limit: "100", cursor: "abc" })).toEqual({ limit: 100, cursor: "abc" });
    for (const limit of ["0", "101", "1.5", "many"]) {
      expect(pageQuerySchema.safeParse({ limit }).success).toBe(false);
    }
  });

  it("accepts an empty list", () => {
    expect(pageSchema(z.string()).safeParse({ items: [], nextCursor: null }).success).toBe(true);
  });

  it("accepts only a UUID as an idempotency key", () => {
    expect(idempotencyKeySchema.safeParse(crypto.randomUUID()).success).toBe(true);
    expect(idempotencyKeySchema.safeParse("1").success).toBe(false);
  });

  it("refuses internal detail in the health response", () => {
    expect(healthResponseSchema.safeParse({ status: "ok" }).success).toBe(true);
    expect(healthResponseSchema.safeParse({ status: "ok", database: "10.0.0.1" }).success).toBe(false);
  });
});
