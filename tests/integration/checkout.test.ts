import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cartSchema, orderSchema, ordersResponseSchema, ownedCoursesResponseSchema, paymentPageSchema } from "../../src/contracts/commerce";
import type { PaymentReport } from "../../src/server/payments/company";
import { paidOrder as examplePaid, unpaidOrder as exampleUnpaid } from "../support/commerce-examples";
import { readSimulatedMessages } from "../support/simulated-messages";
import { messageAbout, readPaymentPage, signatureOf, type SimulatedMessage, type SimulatedState } from "../support/simulated-payments";
import { Browser, logLines, origin, registerFully, startServer, type TestServer } from "./browser";
import { coupon, inDays, publicBatch, publicCourse, publishRefundTerms, together } from "./order-records";
import { read, refusal } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

/** What the made-up company does, when a test wants something else than usual. */
const company = vi.hoisted(() => ({
  asked: [] as string[],
  closed: [] as string[],
  beforePage: null as (() => Promise<void>) | null,
  find: null as ((paymentId: string) => Promise<unknown>) | null,
}));
vi.mock("../../src/server/payments/simulated", async (original) => {
  const { simulatedCompany } = await original<typeof import("../../src/server/payments/simulated")>();
  return {
    simulatedCompany: () => {
      const real = simulatedCompany();
      return {
        ...real,
        createPage: async (request: Parameters<typeof real.createPage>[0]) => {
          await company.beforePage?.();
          return real.createPage(request);
        },
        findPayment: ({ paymentId }: { paymentId: string }) => {
          company.asked.push(paymentId);
          return company.find ? company.find(paymentId) : Promise.resolve(null);
        },
        closePage: (reference: string) => Promise.resolve(void company.closed.push(reference)),
      };
    },
  };
});

const secret = "made-up-secret-for-tests-made-up-secret";
const query = "?locale=en";
let server: TestServer;
let student: Browser;
let person: string;
let other: Browser;
let otherPerson: string;

beforeAll(async () => {
  server = await startServer();
  await publishRefundTerms(server);
  [student, other] = [await registerFully(server, "buyer@example.invalid"), await registerFully(server, "other-buyer@example.invalid")];
  [person, otherPerson] = [await idOf(server, "buyer@example.invalid"), await idOf(server, "other-buyer@example.invalid")];
});
afterAll(() => server?.stop());
beforeEach(async () => {
  Object.assign(company, { asked: [], closed: [], beforePage: null, find: null });
  await server.sql("delete from app.cart_items");
  await server.sql("delete from app.cart_coupons");
  await server.sql("delete from identity.attempts");
});

const fill = (browser: Browser, course: string, batch?: string) =>
  read(cartSchema, browser, "PUT /cart/items/[id]", { list: "items", batches: batch ? [{ courseId: course, batchId: batch }] : [] }, { id: course, query });
const cartOf = (browser: Browser) => read(cartSchema, browser, "GET /cart", undefined, { query });
const checkOut = async (browser: Browser) =>
  read(paymentPageSchema, browser, "POST /checkout", { quote: (await cartOf(browser)).quote, locale: "en" });
/** From an empty cart to the payment page. */
const start = async (browser: Browser, course: string, batch?: string) => {
  await fill(browser, course, batch);
  return checkOut(browser);
};
const orderOf = (browser: Browser, id: string, locale = "en") => read(orderSchema, browser, "GET /orders/[id]", undefined, { id, query: `?locale=${locale}` });
const pay = (browser: Browser, id: string) => browser.send("POST /orders/[id]/pay", undefined, { id });
const owned = async (browser: Browser) => (await read(ownedCoursesResponseSchema, browser, "GET /my-courses", undefined, { query })).items;

/** The company's server, not a browser. */
async function send(message: SimulatedMessage | string, headers?: Record<string, string>): Promise<Response> {
  const body = typeof message === "string" ? message : JSON.stringify(message);
  const { POST } = await import("../../src/app/api/v1/payment-messages/route");
  return POST(new Request(`${origin}/api/v1/payment-messages`, { method: "POST", body, headers: headers ?? signatureOf(body, secret) }));
}
const say = async (url: string, state: SimulatedState, changes?: Parameters<typeof messageAbout>[2]) => {
  expect((await send(messageAbout(url, state, changes))).status).toBe(200);
};
const results = async (order: string) =>
  (await server.sql<{ result: string }>("select events.result from app.provider_events events join app.payments on payments.id = payment_id where order_id = $1 order by events.id", [order])).map(({ result }) => result);
/** What exists because of this order. */
const made = async (order: string) => {
  const [row] = await server.sql(
    `select (select state from app.orders where id = $1) as state,
      (select count(*)::int from app.ledger_entries where order_id = $1) as entries,
      (select count(*)::int from app.course_access access join app.order_lines lines on lines.id = access.line_id where order_id = $1) as access,
      (select jsonb_agg(kind order by outbox.created_at, kind) from app.outbox join app.payments on payments.id = payment_id where order_id = $1) as messages,
      (select jsonb_agg(review_reason order by payments.created_at) filter (where review_reason is not null) from app.payments where order_id = $1) as reviews`,
    [order],
  );
  return row;
};
const nothing = { entries: 0, access: 0, messages: null, reviews: null };
const bought = { state: "paid", entries: 1, access: 1, messages: ["orderPaid"], reviews: null };
/** Time passes. Its times are fixed, so the test moves them behind the guard's back. */
const later = (order: string, minutes: number) =>
  together(server, async (client) => {
    await client.query("set local session_replication_role = replica");
    const by = `${minutes} minutes`;
    await client.query("update app.orders set created_at = created_at - $2::interval, pay_before = pay_before - $2::interval, held_until = held_until - $2::interval where id = $1", [order, by]);
    await client.query("update app.payments set created_at = created_at - $2::interval, closes_at = closes_at - $2::interval, checked_at = checked_at - $2::interval where order_id = $1", [order, by]);
  });

describe("buying a course", () => {
  it("costs HK$567, and opens only when the company says that it was paid", async () => {
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 3, startsAt: "2027-03-06T02:00:00Z", enrolmentClosesAt: "2027-03-05T15:59:00Z" });
    await coupon(server, "EXAMPLE10", { mostEach: 2 });
    await fill(student, course, batch);
    await read(cartSchema, student, "PUT /cart/coupon", { code: "EXAMPLE10" }, { query });
    const { orderId, url } = await checkOut(student);
    const page = readPaymentPage(url);
    expect(page).toMatchObject({ amountCents: 56_700, currency: "HKD", returnUrl: `${origin}/en/checkout/${orderId}` });

    const like = (order: ReturnType<typeof exampleUnpaid>, changes: object) => {
      const [line] = order.lines;
      const batches = line!.batches.map((item) => ({ ...item, startsAt: "2027-03-06T02:00:00.000Z" }));
      return {
        ...order, id: orderId, number: page.orderNumber, createdAt: expect.any(String) as string, receipts: [],
        lines: [{ ...line, id: expect.any(String) as string, slug: `course-${course}`, batches }], ...changes,
      };
    };
    for (const locale of ["en", "zh-HK"] as const) {
      const shown = await orderOf(student, orderId, locale);
      expect(shown).toEqual(like(exampleUnpaid(locale), { payBefore: expect.any(String) as string }));
      expect(Date.parse(shown.payBefore!) - Date.parse(shown.createdAt)).toBeGreaterThan(29 * 60_000);
    }
    // The student comes back, looks again and again, and even says that it is paid.
    for (let time = 0; time < 3; time += 1) await orderOf(student, orderId);
    expect(await refusal(student.send("POST /payment-messages", messageAbout(url, "paid")))).toBe("ACTION_FORBIDDEN");
    expect(await made(orderId)).toEqual({ ...nothing, state: "awaitingPayment" });
    expect(await owned(student)).toEqual([]);
    expect((await cartOf(student)).unpaidOrderId).toBe(orderId);

    const oneReceipt = { id: expect.any(String) as string, number: expect.stringMatching(/^R-/) as string, kind: "receipt", issuedAt: expect.any(String) as string };
    // Nobody has the page open when the message comes.
    await say(url, "processing");
    expect(await orderOf(student, orderId)).toMatchObject({ state: "awaitingPayment", payment: { state: "processing" }, canPay: false, canCancel: false });
    await say(url, "paid");
    expect(await made(orderId)).toEqual(bought);
    for (const locale of ["en", "zh-HK"] as const) {
      expect(await orderOf(student, orderId, locale)).toEqual(like(examplePaid(locale), { paidAt: expect.any(String) as string, receipts: [oneReceipt] }));
    }
    expect(await owned(student)).toMatchObject([{ courseId: course, slug: `course-${course}`, state: "upcoming", startsAt: "2027-03-06T02:00:00.000Z", endsAt: "2028-03-05T02:00:00.000Z" }]);
    expect(await cartOf(student)).toMatchObject({ items: [], coupon: null, unpaidOrderId: null });
    expect(await server.sql("select kind, amount_cents, currency from app.ledger_entries where order_id = $1", [orderId])).toEqual([{ kind: "payment", amount_cents: 56_700, currency: "HKD" }]);
    // The message itself set off the email, with no queue.
    await vi.waitFor(() => expect(readSimulatedMessages(server.messages, "buyer@example.invalid").filter((message) => "orderId" in message)).toMatchObject([{ kind: "orderPaid", orderId, orderNumber: page.orderNumber }]));
    const { items } = await read(ordersResponseSchema, student, "GET /orders", undefined, { query: "?locale=zh-HK" });
    expect(items).toMatchObject([{ id: orderId, state: "paid", totalCents: 56_700, titles: ["中六代數示例課程"] }]);
  });

  it("makes nothing when the price has changed since", async () => {
    const course = await publicCourse(server);
    const { quote } = await fill(student, course);
    await server.sql(`insert into app.course_versions (course_id, number, state, public_from, content, editors)
      select course_id, 2, 'published', now(), content || '{"price": {"amountCents": 64000, "currency": "HKD"}}', '{}' from app.course_versions where course_id = $1`, [course]);
    const before = await server.sql("select id from app.orders");
    for (const seen of [quote, "a-quote-that-we-never-gave"]) {
      expect(await refusal(student.send("POST /checkout", { quote: seen, locale: "en" }))).toBe("CONFLICT");
    }
    expect(await refusal(student.send("POST /checkout", { quote, locale: "en", totalCents: 1 }))).toContain("VALIDATION_FAILED");
    // Someone else's quote is worth nothing.
    await fill(other, course);
    expect(await refusal(other.send("POST /checkout", { quote: (await cartOf(student)).quote, locale: "en" }))).toBe("CONFLICT");
    expect(await server.sql("select id from app.orders")).toHaveLength(before.length);
  });

  it("answers a repeated request with the same order and page, whatever has happened since", async () => {
    const course = await publicCourse(server);
    const { quote } = await fill(student, course);
    const key = randomUUID();
    const once = () => read(paymentPageSchema, student, "POST /checkout", { quote, locale: "en" }, { key });
    const [first, second] = await Promise.all([once(), once()]);
    expect(second).toEqual(first);
    expect(await refusal(student.send("POST /checkout", { quote, locale: "zh-HK" }, { key }))).toBe("CONFLICT");
    expect(await read(paymentPageSchema, student, "POST /orders/[id]/pay", undefined, { id: first.orderId })).toEqual(first);
    await say(first.url, "paid");
    expect(await once()).toEqual(first);
    expect(await refusal(pay(student, first.orderId))).toBe("CONFLICT");
    expect(await made(first.orderId)).toEqual(bought);
    expect(await server.sql("select state from app.payments where order_id = $1", [first.orderId])).toEqual([{ state: "paid" }]);
  });

  it("is closed without published refund terms or without the login that records payments", async () => {
    const { quote } = await fill(student, await publicCourse(server));
    const closed = async () => {
      expect(await cartOf(student)).toMatchObject({ quote: null, checkout: { isOpen: false, methods: [] } });
      expect(await refusal(student.send("POST /checkout", { quote, locale: "en" }))).toBe("FEATURE_UNAVAILABLE");
    };
    await server.sql("update app.content_items set withdrawn_number = 1, withdrawn_at = now() where slug = 'refunds'");
    await closed();
    await server.sql("update app.content_items set withdrawn_number = null, withdrawn_at = null where slug = 'refunds'");
    vi.stubEnv("PAYMENTS_DATABASE_URL", "");
    await closed();
    vi.stubEnv("PAYMENTS_DATABASE_URL", server.database.payments.href);
    expect((await cartOf(student)).checkout.isOpen).toBe(true);
  });

  it("shows nobody else's order, and is only for students", async () => {
    const { orderId } = await start(student, await publicCourse(server));
    for (const id of [orderId, randomUUID(), "not-an-id"]) {
      expect(await refusal(other.send("GET /orders/[id]", undefined, { id, query }))).toBe("NOT_FOUND");
      expect(await refusal(pay(other, id))).toBe("NOT_FOUND");
      expect(await refusal(other.send("POST /orders/[id]/cancel", undefined, { id, query }))).toBe("NOT_FOUND");
    }
    expect(company.asked).toEqual([]);
    const finance = await staffMember(server, "checkout-finance@example.invalid", "finance");
    expect(await refusal(finance.browser.send("GET /orders", undefined, { query }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(finance.browser.send("GET /my-courses", undefined, { query }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(new Browser().send("POST /checkout", { quote: "x".repeat(16), locale: "en" }))).toBe("UNAUTHENTICATED");
  });

  it("lists orders in pages, newest first", async () => {
    const all = (await read(ordersResponseSchema, student, "GET /orders", undefined, { query })).items.map(({ id }) => id);
    expect(all.length).toBeGreaterThan(2);
    const seen: string[] = [];
    let next = "";
    do {
      const page = await read(ordersResponseSchema, student, "GET /orders", undefined, { query: `${query}&limit=1${next}` });
      seen.push(...page.items.map(({ id }) => id));
      next = page.nextCursor ? `&cursor=${page.nextCursor}` : "";
    } while (next);
    expect(seen).toEqual(all);
  });
});

describe("messages from the payment company", () => {
  it("count once, however often and however many at a time they come", async () => {
    const { orderId, url } = await start(student, await publicCourse(server));
    const message = messageAbout(url, "paid");
    const replies = await Promise.all(Array.from({ length: 10 }, () => send(message)));
    expect(replies.map(({ status }) => status)).toEqual(Array(10).fill(200));
    // The same news under another name.
    await say(url, "paid");
    expect(await made(orderId)).toEqual(bought);
    expect(await results(orderId)).toEqual(["applied", "late"]);
  });

  it("never move a payment backwards", async () => {
    const first = await start(student, await publicCourse(server));
    for (const state of ["paid", "processing", "pending", "failed"] as const) await say(first.url, state);
    expect(await results(first.orderId)).toEqual(["applied", "late", "late", "contradicts"]);
    expect(await made(first.orderId)).toEqual(bought);

    // A payment that failed can still arrive, and one that ended does not start again.
    const second = await start(student, await publicCourse(server));
    for (const state of ["failed", "processing", "paid"] as const) await say(second.url, state);
    expect(await results(second.orderId)).toEqual(["applied", "late", "applied"]);
    expect(await made(second.orderId)).toEqual(bought);
  });

  it("are refused when forged, changed or too old, and leave no trace", async () => {
    const { orderId, url } = await start(student, await publicCourse(server));
    const body = JSON.stringify(messageAbout(url, "paid"));
    const events = await server.sql("select id from app.provider_events");
    for (const headers of [{}, signatureOf(body, "another-made-up-secret-another-made-up"), signatureOf(body, secret, Date.now() - 6 * 60_000), signatureOf(`${body} `, secret)]) {
      expect(await refusal(send(body, headers))).toBe("ACTION_FORBIDDEN");
    }
    expect((await send("x".repeat(70_000), {})).status).toBe(413);
    expect(await server.sql("select id from app.provider_events")).toHaveLength(events.length);
    expect(await made(orderId)).toEqual({ ...nothing, state: "awaitingPayment" });
  });

  it.each([
    ["less money", { amountCents: 1_000 }],
    ["more money", { amountCents: 63_001 }],
    ["another currency", { currency: "USD" }],
  ])("give nothing for %s, and Finance decides", async (_, changes) => {
    const { orderId, url } = await start(student, await publicCourse(server));
    await say(url, "processing", changes);
    expect(await results(orderId)).toEqual(["contradicts"]);
    await say(url, "paid", changes);
    expect(await made(orderId)).toEqual({ state: "underReview", entries: 1, access: 0, messages: ["paymentReview"], reviews: ["wrongAmount"] });
    expect(await orderOf(student, orderId)).toMatchObject({ state: "underReview", payBefore: null, canPay: false, canCancel: false });
    // The right amount afterwards is a contradiction, not a second chance.
    await say(url, "paid");
    expect(await made(orderId)).toMatchObject({ state: "underReview", access: 0 });
  });

  it("give nothing for a payment that is not ours, or that is another one", async () => {
    const { orderId, url } = await start(student, await publicCourse(server));
    await say(url, "paid", { id: randomUUID() });
    await say(url, "paid", { reference: "simulated-another" });
    expect(await results(orderId)).toEqual([]);
    expect(await server.sql("select result from app.provider_events order by id desc limit 2")).toEqual([{ result: "unknown" }, { result: "unknown" }]);
    expect(await made(orderId)).toEqual({ ...nothing, state: "awaitingPayment" });
    expect(logLines.filter((line) => line.includes("payment.unknown"))).toHaveLength(2);
  });

  it.each(["app.ledger_entries", "app.course_access", "app.receipts", "app.notifications", "app.outbox", "app.provider_events"])("save everything or nothing when %s cannot be written", async (table) => {
    const { orderId, url } = await start(student, await publicCourse(server));
    const message = messageAbout(url, "paid");
    await server.sql("create function public.stop() returns trigger language plpgsql as $$ begin raise exception 'made-up fault'; end $$");
    await server.sql(`create trigger stop before insert on ${table} for each row execute function public.stop()`);
    try {
      expect((await send(message)).status).toBe(500);
      expect(await made(orderId)).toEqual({ ...nothing, state: "awaitingPayment" });
    } finally {
      await server.sql("drop function public.stop() cascade");
    }
    // The company sends it again.
    expect((await send(message)).status).toBe(200);
    expect(await made(orderId)).toEqual(bought);
  });
});

describe("late, double and slow payments", () => {
  it("give the course if its place is still free, also after the order was cancelled", async () => {
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 1 });
    const late = await start(student, course, batch);
    await later(late.orderId, 40);
    expect(await orderOf(student, late.orderId)).toMatchObject({ state: "expired", payBefore: null, canPay: false, canCancel: false });
    expect(await refusal(pay(student, late.orderId))).toBe("CONFLICT");
    // Withdrawn and closed since. What was bought still counts.
    await server.sql("update app.content_versions set content = content || $2 where item_id = $1", [batch, { enrolmentClosesAt: inDays(-1) }]);
    await say(late.url, "paid");
    expect(await made(late.orderId)).toEqual(bought);

    const cancelled = await start(student, await publicCourse(server));
    const cancel = () => read(orderSchema, student, "POST /orders/[id]/cancel", undefined, { id: cancelled.orderId, query });
    expect(await cancel()).toMatchObject({ state: "cancelled", payment: { state: "cancelled" } });
    expect(await cancel()).toMatchObject({ state: "cancelled" });
    await vi.waitFor(() => expect(company.closed).toContain(`simulated-${readPaymentPage(cancelled.url).paymentId}`));
    await say(cancelled.url, "paid");
    expect(await made(cancelled.orderId)).toEqual(bought);
    expect(await refusal(student.send("POST /orders/[id]/cancel", undefined, { id: cancelled.orderId, query }))).toBe("CONFLICT");
  });

  it("sell one last place once, when two late payments arrive together", async () => {
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 1 });
    const one = await start(student, course, batch);
    await later(one.orderId, 40);
    const two = await start(other, course, batch);
    await later(two.orderId, 40);
    await Promise.all([say(one.url, "paid"), say(two.url, "paid")]);
    const both = [await made(one.orderId), await made(two.orderId)];
    expect(both).toContainEqual(bought);
    expect(both).toContainEqual({ state: "underReview", entries: 1, access: 0, messages: ["paymentReview"], reviews: ["placeGone"] });
  });

  it("wait for a decision when the student owns the course already", async () => {
    const course = await publicCourse(server);
    const first = await start(student, course);
    // A new checkout replaces the first, and its page is closed.
    const second = await checkOut(student);
    await vi.waitFor(() => expect(company.closed).toContain(`simulated-${readPaymentPage(first.url).paymentId}`));
    expect(await orderOf(student, first.orderId)).toMatchObject({ state: "cancelled" });
    await say(second.url, "paid");
    await say(first.url, "paid");
    expect(await made(second.orderId)).toEqual(bought);
    expect(await made(first.orderId)).toEqual({ state: "underReview", entries: 1, access: 0, messages: ["paymentReview"], reviews: ["alreadyOwned"] });
    expect((await owned(student)).filter(({ courseId }) => courseId === course)).toHaveLength(1);
  });

  it("keep one payment of two for the same order", async () => {
    const { orderId, url } = await start(student, await publicCourse(server));
    await say(url, "failed");
    expect(await orderOf(student, orderId)).toMatchObject({ payment: { state: "failed" }, canPay: true });
    const again = await read(paymentPageSchema, student, "POST /orders/[id]/pay", undefined, { id: orderId });
    expect(again.url).not.toBe(url);
    await Promise.all([say(url, "paid"), say(again.url, "paid")]);
    expect(await made(orderId)).toEqual({ ...bought, entries: 2, reviews: ["paidTwice"] });
    expect(await orderOf(student, orderId)).toMatchObject({ state: "paid" });
  });

  it("keep the place while the company works on it, and give it back when that fails", async () => {
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 1 });
    const { orderId, url } = await start(student, course, batch);
    await say(url, "processing");
    await later(orderId, 60);
    expect(await orderOf(student, orderId)).toMatchObject({ state: "awaitingPayment", payment: { state: "processing" } });
    expect(await refusal(student.send("POST /orders/[id]/cancel", undefined, { id: orderId, query }))).toBe("CONFLICT");
    expect((await fill(other, course, batch)).items[0]!.problems).toEqual(["batchFull"]);
    await fill(student, await publicCourse(server));
    await read(cartSchema, student, "DELETE /cart/items/[id]", undefined, { id: course, query });
    const cart = await cartOf(student);
    expect(cart.unpaidOrderId).toBe(orderId);
    expect(await refusal(student.send("POST /checkout", { quote: cart.quote, locale: "en" }))).toBe("CONFLICT");
    await say(url, "failed");
    expect(await orderOf(student, orderId)).toMatchObject({ state: "expired" });
    expect((await cartOf(other)).items[0]!.problems).toEqual([]);
    // Not for ever either.
    const slow = await start(student, course, batch);
    await say(slow.url, "processing");
    await later(slow.orderId, 25 * 60);
    expect(await orderOf(student, slow.orderId)).toMatchObject({ state: "expired" });
  });

  it("need ten minutes for a new try, and never make the hold longer", async () => {
    const { orderId, url } = await start(student, await publicCourse(server));
    const { payBefore } = await orderOf(student, orderId);
    await later(orderId, 21);
    // The open page can still be used.
    expect(await orderOf(student, orderId)).toMatchObject({ canPay: true });
    await say(url, "failed");
    expect(await orderOf(student, orderId)).toMatchObject({ state: "awaitingPayment", canPay: false, canCancel: true });
    expect(await refusal(pay(student, orderId))).toBe("CONFLICT");
    expect(Date.parse(payBefore!) - Date.parse((await orderOf(student, orderId)).payBefore!)).toBe(21 * 60_000);
  });
});

describe("asking the company", () => {
  it("leaves the order unpaid when it does not answer, and the same request tries again", async () => {
    const { quote } = await fill(student, await publicCourse(server));
    const key = randomUUID();
    const once = () => student.send("POST /checkout", { quote, locale: "en" }, { key });
    company.beforePage = () => Promise.reject(new Error("made-up fault with secret-value"));
    expect(await refusal(once())).toBe("PROVIDER_UNAVAILABLE");
    const { unpaidOrderId } = await cartOf(student);
    expect(await orderOf(student, unpaidOrderId!)).toMatchObject({ state: "awaitingPayment", payment: { state: "pending" }, canPay: true });
    expect(await refusal(pay(student, unpaidOrderId!))).toBe("PROVIDER_UNAVAILABLE");
    company.beforePage = null;
    const page = paymentPageSchema.parse(await (await once()).json());
    expect(page.orderId).toBe(unpaidOrderId);
    expect(await server.sql("select id from app.payments where order_id = $1", [unpaidOrderId])).toEqual([{ id: readPaymentPage(page.url).paymentId }]);
    expect(logLines.join("\n")).not.toContain("secret-value");
  });

  it("happens outside every transaction, and closes a page that came too late", async () => {
    await fill(student, await publicCourse(server));
    let open: unknown[] = [];
    let late = "";
    company.beforePage = async () => {
      company.beforePage = null;
      open = await server.sql("select pid from pg_stat_activity where datname = current_database() and state like 'idle in transaction%'");
      const { unpaidOrderId } = await cartOf(student);
      late = (await server.sql<{ id: string }>("select id from app.payments where order_id = $1", [unpaidOrderId]))[0]!.id;
      await read(orderSchema, student, "POST /orders/[id]/cancel", undefined, { id: unpaidOrderId!, query });
    };
    const { quote } = await cartOf(student);
    expect(await refusal(student.send("POST /checkout", { quote, locale: "en" }))).toBe("CONFLICT");
    expect(open).toEqual([]);
    await vi.waitFor(() => expect(company.closed).toContain(`simulated-${late}`));
  });

  it("finds a payment whose message was lost, and is not repeated by every open page", async () => {
    const { orderId, url } = await start(student, await publicCourse(server));
    const { paymentId, amountCents } = readPaymentPage(url);
    const report: PaymentReport = { paymentId, reference: `simulated-${paymentId}`, state: "paid", currency: "HKD", amountCents, method: "fps" };
    await orderOf(student, orderId);
    // It was just made.
    expect(company.asked).toEqual([]);
    await later(orderId, 1);
    company.find = () => Promise.reject(new Error("made-up fault"));
    expect(await orderOf(student, orderId)).toMatchObject({ state: "awaitingPayment" });
    await later(orderId, 1);
    company.find = () => Promise.resolve(report);
    company.asked = [];
    const shown = await Promise.all([orderOf(student, orderId), orderOf(student, orderId), orderOf(student, orderId)]);
    expect(company.asked).toEqual([paymentId]);
    expect(shown.some(({ state }) => state === "paid")).toBe(true);
    expect(await made(orderId)).toEqual(bought);
    // The message comes after all.
    await say(url, "paid");
    expect(await made(orderId)).toEqual(bought);
  });
});

describe("My Courses", () => {
  it("has one row for each course, the best purchase, and keeps a withdrawn course", async () => {
    await server.sql("delete from app.saved_courses");
    const [ended, now, soon] = [await publicCourse(server), await publicCourse(server), await publicCourse(server)];
    const batch = await publicBatch(server, soon);
    const buyer = await registerFully(server, "owner@example.invalid");
    const buy = async (course: string, chosen?: string) => {
      const page = await start(buyer, course, chosen);
      await say(page.url, "paid");
      return page.orderId;
    };
    const age = (order: string) =>
      together(server, async (client) => {
        await client.query("set local session_replication_role = replica");
        await client.query("update app.course_access set starts_at = starts_at - interval '2 years', ends_at = ends_at - interval '2 years' where line_id in (select id from app.order_lines where order_id = $1)", [order]);
      });
    await buy(soon, batch);
    await age(await buy(ended));
    await age(await buy(now));
    // After it ends, it can be bought again.
    await buy(now);
    await server.sql("update app.courses set withdrawn_number = 1, withdrawn_at = now() where id = $1", [ended]);
    const rows = await owned(buyer);
    expect(rows.map(({ courseId, state }) => [courseId, state])).toEqual([[now, "active"], [soon, "upcoming"], [ended, "ended"]]);
    expect(rows[2]).toMatchObject({ slug: null, title: "Example algebra for S6", batch: null });
    expect(rows[1]!.batch).toMatchObject({ title: "Example spring batch" });
    const first = await read(ownedCoursesResponseSchema, buyer, "GET /my-courses", undefined, { query: `${query}&limit=2` });
    const second = await read(ownedCoursesResponseSchema, buyer, "GET /my-courses", undefined, { query: `${query}&limit=2&cursor=${first.nextCursor}` });
    expect([...first.items, ...second.items]).toEqual(rows);
  });
});

describe("the two database logins", () => {
  const connect = async <Result>(url: URL, work: (pool: Pool) => Promise<Result>) => {
    const pool = new Pool({ connectionString: url.href, max: 1 });
    return work(pool).finally(() => pool.end());
  };
  const forbidden = { code: "42501" };

  it("keep the web app from saying that anything is paid", async () => {
    await connect(server.database.runtime, async (pool) => {
      await pool.query("select set_config('app.person_id', $1, false)", [person]);
      for (const call of [
        "select app.apply_payment_report('simulated', gen_random_uuid(), 'x', 'paid', 'HKD', 1, null, null, null, null, '1 hour')",
        "select app.save_payment_page(gen_random_uuid(), 'x', 'https://x.example')",
        "select app.buy_order(gen_random_uuid())",
        "insert into app.course_access (person_id) values (null)",
        "select * from app.outbox",
      ]) {
        await expect(pool.query(call)).rejects.toMatchObject(forbidden);
      }
    });
  });

  it("keep the payments login from everything but what the company said", async () => {
    await connect(server.database.payments, async (pool) => {
      await pool.query("select set_config('app.person_id', $1, false)", [otherPerson]);
      for (const call of [
        "select * from app.orders", "select * from app.my_orders", "select * from app.payments", "select * from app.profiles",
        "select * from identity.users", "update app.payments set state = 'paid'", "select app.my_cart()", "select app.buy_order(gen_random_uuid())",
      ]) {
        await expect(pool.query(call)).rejects.toMatchObject(forbidden);
      }
    });
    const granted = await server.sql<{ name: string }>(
      "select proname as name from pg_proc join pg_namespace on pg_namespace.oid = pronamespace where nspname in ('app', 'identity') and has_function_privilege('dse_payments', pg_proc.oid, 'execute') order by 1",
    );
    expect(granted.map(({ name }) => name)).toEqual([
      "apply_dispute_report", "apply_payment_report", "apply_refund_report", "note_missing", "payments_to_ask", "refunds_to_settle", "save_payment_page",
    ]);
  });
});

it("writes nothing about a payment or a person in the logs", () => {
  const all = logLines.join("\n");
  expect(all).toContain("POST /api/v1/payment-messages");
  for (const secretValue of ["example.invalid", "simulated-", "56700", "made-up-", "X-Signature"]) expect(all).not.toContain(secretValue);
});
