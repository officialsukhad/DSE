import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cartSchema, paymentPageSchema } from "../../src/contracts/commerce";
import { contentListSchema } from "../../src/contracts/publishing";
import { publicPageSchema } from "../../src/contracts/site-content";
import { contentDrafts } from "../support/catalogue-examples";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { publicCourse } from "./order-records";
import { actOnItem, read, refreshProof, refusal, saveItem, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let student: Browser;
let other: Browser;

beforeAll(async () => {
  server = await startServer();
  admin = await staffMember(server, "admin@example.invalid", "admin");
  [student, other] = [await registerFully(server, "student@example.invalid"), await registerFully(server, "other@example.invalid")];
}, 60_000);
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const refundsPage = async () => {
  const { items } = await read(contentListSchema, admin.browser, "GET /site-content/[kind]", undefined, { parts: { kind: "pages" }, query: "?limit=100" });
  return items.find(({ pageKey }) => pageKey === "refunds")!;
};
async function publish(words: string): Promise<void> {
  const content = { ...contentDrafts.pages, key: "refunds" as const, title: { en: words, "zh-HK": `測試 ${words}` } };
  await actOnItem(admin, "pages", await saveItem(admin, "pages", await refundsPage(), content), "publish", { publishAt: null });
}
const publicPage = (locale: string) => read(publicPageSchema, new Browser(), "GET /pages/[key]", undefined, { parts: { key: "refunds" }, query: `?locale=${locale}` });

async function order(browser: Browser): Promise<string> {
  const query = "?locale=en";
  const id = await publicCourse(server);
  const { quote } = await read(cartSchema, browser, "PUT /cart/items/[id]", { list: "items", batches: [] }, { id, query });
  return (await read(paymentPageSchema, browser, "POST /checkout", { quote, locale: "en" })).orderId;
}
const ask = (browser: Browser, id: string, locale = "en") => browser.send("GET /orders/[id]/refund-terms", undefined, { id, query: `?locale=${locale}` });
const termsOf = (browser: Browser, id: string, locale: string) =>
  read(publicPageSchema, browser, "GET /orders/[id]/refund-terms", undefined, { id, query: `?locale=${locale}` });

describe("the refund terms of an order", () => {
  it("stay the ones it was made under, in both languages, whatever happens to the page", async () => {
    await publish("First terms");
    const first = { en: await publicPage("en"), "zh-HK": await publicPage("zh-HK") };
    const old = await order(student);
    for (const locale of ["en", "zh-HK"] as const) expect(await termsOf(student, old, locale)).toEqual(first[locale]);

    await publish("Second terms");
    const second = await publicPage("en");
    // It replaces the student's unpaid order, which is then cancelled.
    const newer = await order(student);
    expect(second.version).toBeGreaterThan(first.en.version);
    expect(await termsOf(student, newer, "en")).toEqual(second);
    for (const locale of ["en", "zh-HK"] as const) expect(await termsOf(student, old, locale)).toEqual(first[locale]);

    await actOnItem(admin, "pages", await refundsPage(), "withdraw");
    expect(await refusal(new Browser().send("GET /pages/[key]", undefined, { parts: { key: "refunds" }, query: "?locale=en" }))).toBe("NOT_FOUND");
    expect(await termsOf(student, old, "en")).toEqual(first.en);
    expect(await termsOf(student, newer, "en")).toEqual(second);
  });

  it("are for its student alone", async () => {
    await publish("Private to the order");
    const id = await order(student);
    const missing = await refusal(ask(student, randomUUID()));
    expect(missing).toBe("NOT_FOUND");
    expect(await refusal(ask(other, id))).toBe(missing);
    expect(await refusal(ask(student, "not-an-id"))).toBe(missing);
    expect(await refusal(ask(new Browser(), id))).toBe("UNAUTHENTICATED");
    expect(await refusal(ask(admin.browser, id))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(ask(student, id, "fr"))).toMatch(/^VALIDATION_FAILED/);
  });
});
