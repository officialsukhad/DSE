import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageAbout, signatureOf } from "../../support/simulated-payments";
import { paymentCompany } from "../../../src/server/payments/company";
import { simulatedCompany } from "../../../src/server/payments/simulated";

const secret = "made-up-secret-for-tests-made-up-secret";
const set = (settings: Record<string, string>) => {
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
};
beforeEach(() => set({ APP_ENV: "test", APP_ORIGIN: "http://localhost:3000", AUTH_SECRET: secret, DATABASE_URL: "", AUTH_DATABASE_URL: "", PAYMENTS_DATABASE_URL: "" }));
afterEach(() => vi.unstubAllEnvs());

describe("the made-up payment service", () => {
  it("never runs in production", () => {
    set({
      APP_ENV: "production",
      APP_ORIGIN: "https://dse.example.test",
      DATABASE_URL: "postgres://dse_request:made-up@db.example.test/dse",
      AUTH_DATABASE_URL: "postgres://dse_auth:made-up@db.example.test/dse",
      SECOND_STEP_SECRET: "made-up-second-step-secret-for-tests",
      VISITOR_ADDRESS_HEADER: "Visitor-Address",
      SIMULATED_MESSAGES_DIR: "",
    });
    expect(() => simulatedCompany()).toThrow("never runs in production");
    expect(paymentCompany()).toBeNull();
  });

  it("gives the same page for the same payment, at an address where nothing answers", async () => {
    const wanted = {
      paymentId: "00000000-0000-4000-8000-000000000621", orderNumber: "DSE-EXAMPLE1", amountCents: 56_700, currency: "HKD",
      locale: "en" as const, closesAt: new Date(), returnUrl: "http://localhost:3000/en/checkout/made-up", renews: false,
    };
    const page = await simulatedCompany().createPage(wanted);
    expect(page.url).toMatch(/^https:\/\/payments\.example\.invalid\//);
    expect(await simulatedCompany().createPage(wanted)).toEqual(page);
  });

  const body = JSON.stringify(messageAbout("https://payments.example.invalid/pay/00000000-0000-4000-8000-000000000621?amount=56700&currency=HKD", "paid"));
  const read = (headers: Record<string, string>, text = body) => simulatedCompany().readMessage(new Headers(headers), Buffer.from(text));
  const refusal = expect.objectContaining({ code: "ACTION_FORBIDDEN" }) as Error;

  it("reads its own signed message", () => {
    expect(read(signatureOf(body, secret))?.report).toMatchObject({ state: "paid", amountCents: 56_700, currency: "HKD" });
  });

  it("refuses anything else before reading it", () => {
    const right = signatureOf(body, secret);
    const minute = 60_000;
    const wrong: [Record<string, string>, string?][] = [
      [{}],
      [{ ...right, "X-Signature": "" }],
      [{ ...right, "X-Signature": "00".repeat(32) }],
      [{ ...right, "X-Signature": `${right["X-Signature"]}00` }],
      // Another time, another body, another secret.
      [{ ...right, "X-Timestamp": String(Date.now() + 1) }],
      [right, body.replace("56700", "56701")],
      [right, "not json"],
      [signatureOf(body, "another-made-up-secret-another-made-up")],
      // Signed, but too old or from the future.
      [signatureOf(body, secret, Date.now() - 6 * minute)],
      [signatureOf(body, secret, Date.now() + 6 * minute)],
      [signatureOf(body, secret, Number.NaN)],
    ];
    for (const [headers, text] of wrong) expect(() => read(headers, text)).toThrow(refusal);
  });
});
