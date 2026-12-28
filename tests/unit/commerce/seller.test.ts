import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "../../../src/app/api/v1/seller/route";
import { sellerResponseSchema } from "../../../src/contracts/commerce";
import { exampleSeller } from "../../support/commerce-examples";

beforeEach(() => {
  const settings = {
    APP_ORIGIN: "https://dse.example.test",
    DATABASE_URL: "postgres://dse_request:made-up@db.example.test/dse",
    AUTH_DATABASE_URL: "postgres://dse_auth:made-up@db.example.test/dse",
    AUTH_SECRET: "made-up-secret-for-tests-made-up-secret",
    SECOND_STEP_SECRET: "made-up-second-step-secret-for-tests",
    VISITOR_ADDRESS_HEADER: "Visitor-Address",
    RECEIPT_ISSUER: "",
  };
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function read() {
  const response = await GET(new Request("https://dse.example.test/api/v1/seller"));
  expect(response.status).toBe(200);
  return sellerResponseSchema.parse(await response.json()).seller;
}

it("shows anyone the details that were set, without a database", async () => {
  vi.stubEnv("APP_ENV", "production");
  vi.stubEnv("RECEIPT_ISSUER", JSON.stringify(exampleSeller));
  expect(await read()).toEqual(exampleSeller);
});

it("makes nothing up in production, and says so elsewhere", async () => {
  vi.stubEnv("APP_ENV", "production");
  expect(await read()).toBeNull();
  vi.stubEnv("APP_ENV", "staging");
  expect((await read())?.name).toEqual({ en: "Example Education (made up)", "zh-HK": "示例教育（虛構）" });
});
