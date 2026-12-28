import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

const local = { APP_ENV: "development", APP_ORIGIN: "http://localhost:3000" };
const live = {
  APP_ENV: "production",
  APP_ORIGIN: "https://dse.example",
  DATABASE_URL: "postgres://dse_request.project:made-up@db.example:6543/postgres",
  AUTH_DATABASE_URL: "postgres://dse_auth.project:made-up@db.example:6543/postgres",
  AUTH_SECRET: "made-up-secret-made-up-secret-made-up",
  SECOND_STEP_SECRET: "made-up-second-step-secret-made-up",
  VISITOR_ADDRESS_HEADER: "Visitor-Address",
};
const localDatabase = "postgres://dse_request:made-up@localhost:5432/dse";

function messageFor(source: Record<string, string | undefined>): string {
  try {
    readEnv(source);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("Expected the settings to be refused");
}

describe("server settings", () => {
  it.each([local, live])("accepts $APP_ENV at $APP_ORIGIN", (source) => {
    expect(readEnv(source)).toEqual(source);
  });

  it("accepts a local database and the commit it was built from", () => {
    const source = { ...local, DATABASE_URL: localDatabase, RELEASE_SHA: "452976f" };
    expect(readEnv(source)).toEqual(source);
  });

  it.each(["https://traces.example/otlp", "http://localhost:4318"])("accepts traces going to %s", (address) => {
    const source = { ...local, OTEL_EXPORTER_OTLP_ENDPOINT: address };
    expect(readEnv(source)).toEqual(source);
  });

  it("needs both cache settings or neither", () => {
    const both = { UPSTASH_REDIS_REST_URL: "https://cache.example", UPSTASH_REDIS_REST_TOKEN: "made-up-token" };
    expect(readEnv({ ...live, ...both })).toEqual({ ...live, ...both });
    for (const name of Object.keys(both)) expect(messageFor({ ...live, ...both, [name]: "" })).toContain(`- ${name} is missing`);
  });

  it("needs all the queue's settings or none, and the login that does its work", () => {
    const all = {
      QSTASH_TOKEN: "made-up-token",
      QSTASH_CURRENT_SIGNING_KEY: "made-up-signing-key-1",
      QSTASH_NEXT_SIGNING_KEY: "made-up-signing-key-2",
      JOBS_DATABASE_URL: "postgres://dse_jobs:made-up@db.example/dse",
    };
    expect(readEnv({ ...live, ...all })).toEqual({ ...live, ...all });
    for (const name of Object.keys(all)) expect(messageFor({ ...live, ...all, [name]: "" })).toContain(`- ${name} is missing`);
    expect(readEnv({ ...live, JOBS_DATABASE_URL: all.JOBS_DATABASE_URL })).toEqual({ ...live, JOBS_DATABASE_URL: all.JOBS_DATABASE_URL });
  });

  it.each(["X-Forwarded-For", "x-forwarded-for", "Forwarded", "Visitor Address"])("never takes a visitor's address from %s", (name) => {
    expect(messageFor({ ...live, VISITOR_ADDRESS_HEADER: name })).toContain("VISITOR_ADDRESS_HEADER must be the name of a header that the hosting sets itself");
  });

  it("reads who issues receipts, complete and in both languages", () => {
    const issuer = { name: { en: "Example (made up)", "zh-HK": "示例（虛構）" }, address: { en: "1 Example Road", "zh-HK": "示例道1號" }, registrationNumber: null };
    expect(readEnv({ ...live, RECEIPT_ISSUER: JSON.stringify(issuer) })).toEqual({ ...live, RECEIPT_ISSUER: issuer });
    for (const wrong of ["secret-value", "{}", JSON.stringify({ ...issuer, name: { en: "secret-value" } })]) {
      const message = messageFor({ ...live, RECEIPT_ISSUER: wrong });
      expect(message).toContain("- RECEIPT_ISSUER");
      expect(message).not.toContain("secret-value");
    }
  });

  it("reads EMAIL_DAILY_LIMIT as a number, and refuses anything else", () => {
    const withLimit = (EMAIL_DAILY_LIMIT: string) => ({ ...local, EMAIL_DAILY_LIMIT });
    expect(readEnv(withLimit("0"))).toEqual({ ...local, EMAIL_DAILY_LIMIT: 0 });
    expect(readEnv(withLimit(""))).toEqual(local);
    for (const wrong of ["many", "-1", "1.5"]) expect(messageFor(withLimit(wrong))).toContain("EMAIL_DAILY_LIMIT must be");
  });

  it("reads REGISTRATION_OPEN as true or false only", () => {
    const withSwitch = (REGISTRATION_OPEN: string) => ({ ...live, REGISTRATION_OPEN });
    expect(readEnv(withSwitch("true"))).toEqual({ ...live, REGISTRATION_OPEN: true });
    expect(readEnv(withSwitch("false"))).toEqual({ ...live, REGISTRATION_OPEN: false });
    expect(readEnv(withSwitch(""))).toEqual(live);
    for (const wrong of ["yes", "1", "TRUE"]) expect(messageFor(withSwitch(wrong))).toContain("REGISTRATION_OPEN must be true or false");
  });

  it("treats a blank optional setting as unset", () => {
    expect(readEnv({ ...local, DATABASE_URL: "", OTEL_EXPORTER_OTLP_ENDPOINT: "", RELEASE_SHA: "" })).toEqual(local);
  });

  it.each([
    ["staging", false],
    ["production", false],
    ["preview", true],
  ])("in %s, starting without a database or a secret is allowed: %s", (APP_ENV, allowed) => {
    for (const name of ["DATABASE_URL", "AUTH_DATABASE_URL", "AUTH_SECRET", "SECOND_STEP_SECRET", "VISITOR_ADDRESS_HEADER"]) {
      const start = () => readEnv({ ...live, APP_ENV, [name]: undefined });
      if (allowed) expect(start).not.toThrow();
      else expect(start).toThrow(`- ${name} is missing`);
    }
  });

  it.each([
    ["development", true],
    ["test", true],
    ["preview", false],
    ["staging", false],
    ["production", false],
  ])("in %s, simulated messages are allowed: %s", (APP_ENV, allowed) => {
    const base = allowed ? local : live;
    const start = () => readEnv({ ...base, APP_ENV, SIMULATED_MESSAGES_DIR: "messages" });
    if (allowed) expect(start).not.toThrow();
    else expect(start).toThrow("simulated messages are for development and test only");
  });

  it("returns only the settings it knows", () => {
    expect(readEnv({ ...local, OTHER: "x" })).toEqual(local);
  });

  it.each([undefined, ""])("names every missing setting (%j)", (value) => {
    const message = messageFor({ APP_ENV: value, APP_ORIGIN: value });
    expect(message).toContain("APP_ENV is missing");
    expect(message).toContain("APP_ORIGIN is missing");
  });

  it.each([
    ["an unknown environment", { ...live, APP_ENV: "secret-value" }],
    ["an origin that is not an address", { ...live, APP_ORIGIN: "secret-value" }],
    ["an origin with a path", { ...live, APP_ORIGIN: "https://secret-value.example/path" }],
    ["an origin with a password", { ...live, APP_ORIGIN: "https://a:secret-value@dse.example" }],
    ["another protocol", { ...live, APP_ORIGIN: "ftp://secret-value.example" }],
    ["plain http in production", { ...live, APP_ORIGIN: "http://secret-value.example" }],
    ["localhost in production", { ...live, APP_ORIGIN: "https://localhost" }],
    ["a public address in development", { ...local, APP_ORIGIN: "https://secret-value.example" }],
    ["a database that is not an address", { ...live, DATABASE_URL: "secret-value" }],
    ["the migration login", { ...live, DATABASE_URL: "postgres://dse_migrator:secret-value@db.example/dse" }],
    ["the administrator login", { ...live, DATABASE_URL: "postgres://postgres:secret-value@db.example/dse" }],
    ["a database login with no password", { ...live, DATABASE_URL: "postgres://dse_request@secret-value.example/dse" }],
    ["an option that weakens encryption", { ...live, DATABASE_URL: `${live.DATABASE_URL}?sslmode=secret-value` }],
    ["a remote database in development", { ...local, DATABASE_URL: "postgres://dse_request:x@secret-value.example/dse" }],
    ["a local database in production", { ...live, DATABASE_URL: "postgres://dse_request:secret-value@localhost/dse" }],
    ["the web app's login for signing in", { ...live, AUTH_DATABASE_URL: "postgres://dse_request:secret-value@db.example/dse" }],
    ["the web app's login for payments", { ...live, PAYMENTS_DATABASE_URL: "postgres://dse_request:secret-value@db.example/dse" }],
    ["the web app's login for jobs", { ...live, JOBS_DATABASE_URL: "postgres://dse_request:secret-value@db.example/dse" }],
    ["a login that only starts like ours", { ...live, AUTH_DATABASE_URL: "postgres://dse_authx:secret-value@db.example/dse" }],
    ["a short secret", { ...live, AUTH_SECRET: "secret-value" }],
    ["traces sent without encryption", { ...live, OTEL_EXPORTER_OTLP_ENDPOINT: "http://secret-value.example" }],
    ["a cache without encryption", { ...live, UPSTASH_REDIS_REST_URL: "http://secret-value.example", UPSTASH_REDIS_REST_TOKEN: "x" }],
    ["a cache token with a line break", { ...live, UPSTASH_REDIS_REST_URL: "https://cache.example", UPSTASH_REDIS_REST_TOKEN: "secret-value\nx" }],
    ["a release that is not a commit", { ...live, RELEASE_SHA: "secret-value" }],
  ])("refuses %s without printing the value", (_, source) => {
    const message = messageFor(source);
    expect(message).toMatch(/- (APP_ENV|APP_ORIGIN|DATABASE_URL|AUTH_DATABASE_URL|PAYMENTS_DATABASE_URL|JOBS_DATABASE_URL|AUTH_SECRET|OTEL_EXPORTER_OTLP_ENDPOINT|UPSTASH_REDIS_REST_(URL|TOKEN)|RELEASE_SHA) /);
    expect(message).not.toContain("secret-value");
  });
});

describe("the AI", () => {
  it("has a stand-in that is never for production", () => {
    const on = { AI_ALLOWED: "true", AI_PROVIDER: "simulated", SIMULATED_AI: "slow" };
    expect(readEnv({ ...local, ...on })).toEqual({ ...local, ...on, AI_ALLOWED: true });
    expect(messageFor({ ...live, ...on })).toContain("- AI_PROVIDER does not suit APP_ENV");
    expect(messageFor({ ...live, SIMULATED_AI: "slow" })).toContain("- SIMULATED_AI does not suit APP_ENV");
    expect(messageFor({ ...local, AI_PROVIDER: "someone" })).toContain("AI_PROVIDER must be simulated");
  });
});
