import { afterEach, expect, it, vi } from "vitest";
import { sellerNames } from "./messages";

afterEach(() => vi.unstubAllEnvs());

function startWith(APP_ENV: string, RECEIPT_ISSUER = "") {
  const settings = {
    APP_ENV,
    APP_ORIGIN: "https://dse.example.test",
    DATABASE_URL: "postgres://dse_request:made-up@db.example.test/dse",
    AUTH_DATABASE_URL: "postgres://dse_auth:made-up@db.example.test/dse",
    AUTH_SECRET: "made-up-secret-for-tests-made-up-secret",
    SECOND_STEP_SECRET: "made-up-second-step-secret-for-tests",
    VISITOR_ADDRESS_HEADER: "Visitor-Address",
    RECEIPT_ISSUER,
  };
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
}

it("ends an email with the seller's name in the email's own language, or in both", () => {
  startWith("staging");
  expect(sellerNames("en")).toEqual(["Example Education (made up)"]);
  expect(sellerNames("zh-HK")).toEqual(["示例教育（虛構）"]);
  expect(sellerNames("both")).toEqual(["Example Education (made up)", "示例教育（虛構）"]);
});

it("names nobody in production until the client's details are set", () => {
  startWith("production");
  expect(sellerNames("both")).toEqual([]);
  startWith("production", JSON.stringify({ name: { en: "Client", "zh-HK": "客戶" }, address: { en: "A", "zh-HK": "甲" }, registrationNumber: null }));
  expect(sellerNames("both")).toEqual(["Client", "客戶"]);
});
