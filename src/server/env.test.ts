import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

const local = { APP_ENV: "development", APP_ORIGIN: "http://localhost:3000" };
const live = { APP_ENV: "production", APP_ORIGIN: "https://dse.example" };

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
  ])("refuses %s without printing the value", (_, source) => {
    const message = messageFor(source);
    expect(message).toMatch(/- APP_(ENV|ORIGIN) /);
    expect(message).not.toContain("secret-value");
  });
});
