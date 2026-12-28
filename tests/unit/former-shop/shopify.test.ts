import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPage, ShopProblem, tryConnection } from "../../../src/server/former-shop/shopify";

const settings = { store: "made-up.myshopify.com", clientId: "made-up-client", clientSecret: "made-up-client-secret" };
const asked = { cursor: null, from: "2026-12-01T00:00:00.000Z", to: "2026-12-27T00:00:00.000Z" };
const money = (amount: string) => ({ shopMoney: { amount, currencyCode: "HKD" } });
const node = {
  legacyResourceId: "501", name: "#1001", processedAt: "2026-01-05T06:03:20Z", cancelledAt: null, test: false, email: "parent@example.invalid", note: "For Siu Ming", displayFinancialStatus: "PARTIALLY_REFUNDED",
  totalPriceSet: money("630.0"), totalRefundedSet: money("100.0"),
  transactions: [
    { kind: "AUTHORIZATION", status: "SUCCESS", processedAt: "2026-01-09T00:00:00Z" }, { kind: "SALE", status: "FAILURE", processedAt: "2026-01-08T00:00:00Z" },
    { kind: "CAPTURE", status: "SUCCESS", processedAt: "2026-01-06T00:00:00Z" }, { kind: "REFUND", status: "SUCCESS", processedAt: "2026-01-10T00:00:00Z" },
  ],
  lineItems: { pageInfo: { hasNextPage: false }, nodes: [{ name: "Algebra - Book 1", variantTitle: "Book 1", sku: "ALG", quantity: 1, product: { legacyResourceId: "7" }, variant: { legacyResourceId: "8" } }] },
};
const pageOf = (nodes: object[], endCursor: string | null = null) => ({ data: { orders: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } } });
const allScopes = "read_orders,read_all_orders,read_products,read_customers";

const calls = vi.fn<typeof fetch>();
let scope: string;
let version: string;
let answer: () => Response;
const page = (nodes: object[], next?: string) => () => Response.json(pageOf(nodes, next), { headers: { "X-Shopify-API-Version": version } });

beforeEach(() => {
  [scope, version, answer] = [allScopes, "2026-10", page([node])];
  calls.mockReset().mockImplementation((url) => Promise.resolve(String(url).endsWith("/oauth/access_token") ? Response.json({ access_token: "made-up-token", scope, expires_in: 86_399 }) : answer()));
  vi.stubGlobal("fetch", calls);
});
afterEach(() => vi.unstubAllGlobals());

async function problem(work: () => Promise<unknown> = () => readPage(settings, asked)) {
  try {
    await work();
    return null;
  } catch (error) {
    if (!(error instanceof ShopProblem)) throw error;
    return [error.problem, error.waitSeconds];
  }
}

describe("reading the shop", () => {
  it("asks for one page of a time, and gives the same order as the file would", async () => {
    answer = page([node], "next-page");
    const found = await readPage(settings, { ...asked, cursor: "this-page" });
    expect(found.next).toBe("next-page");
    expect(found.orders).toEqual([{
      sourceId: "501", number: "#1001", paidAt: "2026-01-06T00:00:00.000Z", payment: "partlyRefunded", currency: "HKD", paidCents: 63_000, refundedCents: 10_000, email: "parent@example.invalid", hasNote: true, isTest: false,
      isInvalid: false, amountsDiffer: false, lines: [{ key: "ALG\nalgebra - book 1", productId: "7", variantId: "8", sku: "ALG", title: "Algebra - Book 1", variant: "Book 1", quantity: 1 }],
    }]);
    const [url, init] = calls.mock.calls[1]!;
    expect(url).toBe("https://made-up.myshopify.com/admin/api/2026-10/graphql.json");
    const { query, variables } = JSON.parse(init!.body as string) as { query: string; variables: unknown };
    expect(variables).toEqual({ after: "this-page", filter: "updated_at:>='2026-12-01T00:00:00.000Z' AND updated_at:<'2026-12-27T00:00:00.000Z'" });
    // It can only read.
    expect(query).toMatch(/^query /);
    expect(query).not.toMatch(/mutation|phone|address/i);
  });

  it("takes an order that was not paid, was cancelled, or has too much in it", async () => {
    answer = page([
      { ...node, displayFinancialStatus: "PENDING", totalRefundedSet: money("0.0"), transactions: [] }, { ...node, displayFinancialStatus: "PAID", totalRefundedSet: money("0.0"), transactions: [] },
      { ...node, displayFinancialStatus: "VOIDED", cancelledAt: "2026-01-07T00:00:00Z" }, { ...node, lineItems: { ...node.lineItems, pageInfo: { hasNextPage: true } } }, { ...node, displayFinancialStatus: null },
    ]);
    const { orders } = await readPage(settings, asked);
    expect(orders.map(({ payment, paidAt, isInvalid }) => [payment, paidAt, isInvalid])).toEqual([
      ["pending", null, false], ["paid", "2026-01-05T06:03:20.000Z", false], ["cancelled", null, false], ["partlyRefunded", "2026-01-06T00:00:00.000Z", true], ["unknown", null, false],
    ]);
  });

  it("knows what its key can do, and refuses one that can write", async () => {
    expect(await tryConnection(settings)).toBe("ready");
    scope = "read_orders read_products";
    expect(await tryConnection(settings)).toBe("limited");
    for (const bad of [`${allScopes},write_orders`, `${allScopes},unauthenticated_write_checkouts`]) {
      scope = bad;
      expect(await problem()).toEqual(["mayWrite", null]);
    }
    scope = "read_products";
    expect(await problem()).toEqual(["refused", null]);
    // Nothing was asked with such a key.
    expect(calls.mock.calls.every(([url]) => String(url).endsWith("/oauth/access_token"))).toBe(true);
  });

  it("stops at another version, or at something that it does not know", async () => {
    version = "2027-10";
    expect(await problem()).toEqual(["otherVersion", null]);
    version = "2026-10";
    answer = () => Response.json({ data: { orders: null } }, { headers: { "X-Shopify-API-Version": version } });
    expect(await problem()).toEqual(["otherVersion", null]);
    answer = page([node], "same");
    expect(await problem(() => readPage(settings, { ...asked, cursor: "same" }))).toEqual(["otherVersion", null]);
  });

  it("waits as long as the shop says, and not when it refused", async () => {
    const failing = (status: number, body: object = {}, more: Record<string, string> = {}) => () => Response.json(body, { status, headers: { "X-Shopify-API-Version": version, ...more } });
    answer = failing(429, {}, { "Retry-After": "2.0" });
    expect(await problem()).toEqual(["busy", 2]);
    answer = failing(429);
    expect(await problem()).toEqual(["busy", 10]);
    const throttled = { errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] };
    answer = failing(200, { ...throttled, extensions: { cost: { requestedQueryCost: 800, actualQueryCost: null, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 150, restoreRate: 100 } } } });
    expect(await problem()).toEqual(["busy", 7]);
    answer = failing(200, throttled);
    expect(await problem()).toEqual(["busy", 10]);
    answer = failing(503);
    expect(await problem()).toEqual(["notReached", 120]);
    answer = failing(403);
    expect(await problem()).toEqual(["refused", null]);
    answer = failing(200, { errors: [{ message: "No", extensions: { code: "ACCESS_DENIED" } }] });
    expect(await problem()).toEqual(["refused", null]);
    calls.mockRejectedValue(new TypeError("made up"));
    expect(await problem()).toEqual(["notReached", 120]);
  });
});
