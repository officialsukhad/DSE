import { afterEach, expect, it, vi } from "vitest";
import { isSelling, methodsOffered, receiptIssuer } from "./rules";

afterEach(() => vi.unstubAllEnvs());

const live = {
  APP_ORIGIN: "https://dse.example.test",
  DATABASE_URL: "postgres://dse_request:made-up@db.example.test/dse",
  AUTH_DATABASE_URL: "postgres://dse_auth:made-up@db.example.test/dse",
  PAYMENTS_DATABASE_URL: "postgres://dse_payments:made-up@db.example.test/dse",
  AUTH_SECRET: "made-up-secret-for-tests-made-up-secret",
  SIMULATED_MESSAGES_DIR: "",
  SECOND_STEP_SECRET: "made-up-second-step-secret-for-tests",
  VISITOR_ADDRESS_HEADER: "Visitor-Address",
};

it("sells nothing in production while no payment company is connected", () => {
  for (const [name, value] of Object.entries({ ...live, APP_ENV: "production" })) vi.stubEnv(name, value);
  expect([isSelling(), methodsOffered()]).toEqual([false, []]);
});

it("never puts made-up company details on a real receipt", () => {
  for (const [name, value] of Object.entries({ ...live, APP_ENV: "production", RECEIPT_ISSUER: "" })) vi.stubEnv(name, value);
  expect(receiptIssuer()).toBeNull();
  vi.stubEnv("APP_ENV", "staging");
  expect(receiptIssuer()?.name.en).toContain("made up");
});

it("sells with the made-up payment service on the other sites", () => {
  for (const [name, value] of Object.entries({ ...live, APP_ENV: "staging" })) vi.stubEnv(name, value);
  expect(isSelling()).toBe(true);
  expect(methodsOffered().length).toBeGreaterThan(0);
  // Without the login that records payments, money would arrive and nobody would get a course.
  vi.stubEnv("PAYMENTS_DATABASE_URL", "");
  expect(isSelling()).toBe(false);
});
