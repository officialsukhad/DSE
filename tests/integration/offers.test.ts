import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cartSchema, notificationsResponseSchema, paymentPageSchema } from "../../src/contracts/commerce";
import { managedRefundSchema } from "../../src/contracts/commerce-staff";
import {
  managedSubscriptionsResponseSchema, offerOptionsSchema, referralSchema, subscriptionPlanSchema, subscriptionPlansResponseSchema, subscriptionSchema, subscriptionsResponseSchema, type SubscriptionPlan,
} from "../../src/contracts/finance";
import type { ChargeRequest } from "../../src/server/payments/company";
import { readSimulatedMessages } from "../support/simulated-messages";
import { messageAbout, messageAboutRefund, signatureOf, type SimulatedMessage, type SimulatedState } from "../support/simulated-payments";
import { Browser, origin, registerFully, startServer, type TestServer } from "./browser";
import { coupon, publicCourse, publishRefundTerms } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

/** What the made-up company was asked to charge. A real one would charge each payment once. */
const company = vi.hoisted(() => ({ charged: [] as ChargeRequest[], isDown: false }));
vi.mock("../../src/server/payments/simulated", async (original) => {
  const { simulatedCompany } = await original<typeof import("../../src/server/payments/simulated")>();
  return {
    simulatedCompany: () => {
      const real = simulatedCompany();
      return {
        ...real,
        chargeAgain: (request: ChargeRequest) => {
          company.charged.push(request);
          return company.isDown ? Promise.reject(new Error("no answer")) : real.chargeAgain(request);
        },
      };
    },
  };
});

const day = 86_400_000;
const secret = "made-up-secret-for-tests-made-up-secret";
let server: TestServer;
let finance: Staff;
let marketing: Staff;
let admin: Staff;
let courses: string[];
let count = 0;

beforeAll(async () => {
  server = await startServer();
  await publishRefundTerms(server);
  [admin, finance, marketing] = [await staffMember(server, "offers-admin@example.invalid", "admin"), await staffMember(server, "offers-finance@example.invalid", "finance"), await staffMember(server, "offers-marketing@example.invalid", "marketing")];
  courses = [await publicCourse(server, { price: { amountCents: 60_000, currency: "HKD" } }), await publicCourse(server, { price: { amountCents: 30_000, currency: "HKD" } })];
});
afterAll(() => server?.stop());
beforeEach(async () => {
  vi.stubEnv("SUBSCRIPTIONS", "true");
  vi.stubEnv("REFERRALS", "true");
  Object.assign(company, { charged: [], isDown: false });
  await server.sql("delete from identity.attempts");
  await refreshProof(server);
});

interface Person { browser: Browser; id: string }
async function person(): Promise<Person> {
  const email = `offers-${++count}@example.invalid`;
  return { browser: await registerFully(server, email), id: await idOf(server, email) };
}
const title = { en: "All of it", "zh-HK": "全部課程" };
const planLike = (changes: object = {}) => ({ title, description: title, priceCents: 10_001, every: "month", courseIds: courses, ...changes });
async function openPlan(changes: object = {}): Promise<SubscriptionPlan> {
  const made = await read(subscriptionPlanSchema, finance.browser, "POST /managed-plans", planLike(changes));
  const { id, ...rest } = made;
  return read(subscriptionPlanSchema, finance.browser, "PUT /managed-plans/[id]", { ...rest, isOpen: true }, { id });
}
const subscribe = ({ browser }: Person, { id, version }: SubscriptionPlan, key?: string) => browser.send("POST /subscriptions", { planId: id, version, agreesToRenewal: true }, { key });
const mine = async ({ browser }: Person) => (await read(subscriptionsResponseSchema, browser, "GET /subscriptions")).items;
const cancel = ({ browser }: Person, id: string, version = 1) => browser.send("POST /subscriptions/[id]/cancel", { version }, { parts: { id } });

async function say(message: SimulatedMessage): Promise<void> {
  const body = JSON.stringify(message);
  const { POST } = await import("../../src/app/api/v1/payment-messages/route");
  expect((await POST(new Request(`${origin}/api/v1/payment-messages`, { method: "POST", body, headers: signatureOf(body, secret) }))).status).toBe(200);
}
/** What the company says about something that it charged by itself. */
const about = ({ paymentId, amountCents }: ChargeRequest, state: SimulatedState) => messageAbout(`https://payments.example.invalid/pay/${paymentId}?order=x&amount=${amountCents}&currency=HKD&return=x`, state);
async function subscribed(who: Person, plan: SubscriptionPlan) {
  const { url, orderId } = paymentPageSchema.parse(await (await subscribe(who, plan)).json());
  await say(messageAbout(url, "paid"));
  const known = (await mine(who)).find((each) => each.plan.id === plan.id && each.state === "active")!;
  return { ...known, orderId };
}
const run = async () => (await import("../../src/server/finance/offers")).renewSubscriptions();
/** The day of the next charge comes, by moving the subscription back in time. */
const pass = (id: string, days: number) =>
  server.sql("update app.subscriptions set charge_at = charge_at - make_interval(days => $2), paid_until = paid_until - make_interval(days => $2), anchor_at = anchor_at - make_interval(days => $2) where id = $1", [id, days]);
const due = (id: string) => server.sql("update app.subscriptions set charge_at = now() where id = $1", [id]);
const ordersOf = (id: string) => server.sql<{ state: string; total: number }>("select state, total_cents as total from app.orders where subscription_id = $1 order by created_at", [id]);
const activeCourses = async (who: Person) => (await server.sql<{ id: string }>("select distinct course_id as id from app.course_access where person_id = $1 and withdrawn_at is null and ends_at > now()", [who.id])).length;

/** One person starts it, another agrees, and the company pays back everything. */
async function refundAll(orderId: string): Promise<void> {
  const lines = await server.sql<{ lineId: string; amountCents: number }>('select id as "lineId", paid_cents as "amountCents" from app.order_lines where order_id = $1 order by position', [orderId]);
  const { id, version } = await read(managedRefundSchema, finance.browser, "POST /managed-refunds", { orderId, lines, note: "Agreed", message: null });
  await read(managedRefundSchema, admin.browser, "POST /managed-refunds/[id]/actions", { action: "confirm", version, note: "Agreed" }, { id });
  await say(messageAboutRefund(id, lines.reduce((sum, { amountCents }) => sum + amountCents, 0), "succeeded"));
}

describe("while they are off", () => {
  it("refuses every request, charges nothing, and gives nothing for a code", async () => {
    const [who, friend] = [await person(), await person()];
    const { id } = await subscribed(who, await openPlan());
    const { code } = await read(referralSchema, who.browser, "GET /referral");
    vi.stubEnv("SUBSCRIPTIONS", "");
    vi.stubEnv("REFERRALS", "");
    expect(await read(offerOptionsSchema, new Browser(), "GET /offer-options")).toEqual({ subscriptions: false, referrals: false, gifts: false, groups: false, schoolLicences: false });
    for (const answer of [
      new Browser().send("GET /subscription-plans"), who.browser.send("GET /subscriptions"), who.browser.send("GET /referral"), cancel(who, id), finance.browser.send("GET /managed-plans"), finance.browser.send("GET /managed-subscriptions"),
      finance.browser.send("POST /managed-plans", planLike()), who.browser.send("POST /subscriptions", { planId: id, version: 1, agreesToRenewal: true }),
    ]) expect(await refusal(answer)).toBe("FEATURE_UNAVAILABLE");
    await due(id);
    await run();
    expect([company.charged, await ordersOf(id)]).toEqual([[], [expect.objectContaining({ state: "paid" })]]);
    await friend.browser.send("PUT /cart/items/[id]", { list: "items", batches: [] }, { id: courses[0]!, query: "?locale=en" });
    expect(await read(cartSchema, friend.browser, "PUT /cart/coupon", { code }, { query: "?locale=en" })).toMatchObject({ discountCents: 0, coupon: { problem: "notValid" } });
  });
});

describe("a plan", () => {
  it("is made closed, by Finance or a Super admin, with proof", async () => {
    const who = await person();
    for (const { browser } of [marketing, who]) {
      expect(await refusal(browser.send("POST /managed-plans", planLike()))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("GET /managed-subscriptions"))).toBe("FORBIDDEN");
    }
    const key = randomUUID();
    const add = () => finance.browser.send("POST /managed-plans", planLike(), { key });
    const replies = await Promise.all([add(), add()]);
    const [made, again] = await Promise.all(replies.map(async (reply) => subscriptionPlanSchema.parse(await reply.json())));
    expect(again).toEqual(made);
    expect(made).toMatchObject({ isOpen: false, version: 1, courseIds: courses });
    const seen = async () => (await read(subscriptionPlansResponseSchema, new Browser(), "GET /subscription-plans")).items.map(({ id }) => id);
    expect(await seen()).not.toContain(made!.id);
    expect(await refusal(subscribe(who, made!))).toBe("NOT_FOUND");
    const { id, ...rest } = made!;
    const save = (changes: object) => finance.browser.send("PUT /managed-plans/[id]", { ...rest, ...changes }, { id });
    expect((await save({ isOpen: true })).status).toBe(200);
    expect(await seen()).toContain(id);
    expect(await refusal(save({ isOpen: false }))).toBe("CONFLICT");
    const bundle = await publicCourse(server, { type: "bundle", bundledCourses: courses } as never);
    expect(await refusal(save({ version: 2, courseIds: [courses[0], randomUUID(), bundle, courses[0]], priceCents: 399 }))).toBe("VALIDATION_FAILED, courseIds.1 INVALID_FORMAT, courseIds.2 INVALID_FORMAT, courseIds.3 INVALID_FORMAT, priceCents INVALID_FORMAT");
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 day', second_step_confirmed_at = now() - interval '1 day' where user_id = $1", [finance.id]);
    expect(await refusal(save({ version: 2 }))).toMatch(/PASSWORD_REQUIRED|SECOND_STEP_REQUIRED/);
  });
});

describe("a subscription", () => {
  it("begins when it is paid, as an ordinary order that adds up", async () => {
    const who = await person();
    const plan = await openPlan();
    const key = randomUUID();
    const replies = await Promise.all([subscribe(who, plan, key), subscribe(who, plan, key)]);
    const [page, again] = await Promise.all(replies.map(async (reply) => paymentPageSchema.parse(await reply.json())));
    expect(again).toEqual(page);
    expect(await refusal(subscribe(who, { ...plan, version: 1 }))).toBe("CONFLICT");
    expect(await mine(who)).toMatchObject([{ state: "awaitingPayment", startedAt: null, renewsAt: null, canCancel: true }]);
    expect(await activeCourses(who)).toBe(0);
    await say(messageAbout(page!.url, "paid"));
    const [known] = await mine(who);
    expect(known).toMatchObject({ state: "active", priceCents: 10_001, every: "month", canCancel: true });
    const length = Date.parse(known!.paidUntil!) - Date.parse(known!.startedAt!);
    expect([28, 29, 30, 31]).toContain(length / day);
    expect(Date.parse(known!.paidUntil!) - Date.parse(known!.renewsAt!)).toBe(day);
    const lines = await server.sql<{ price: number; ends: Date }>(
      "select price_cents as price, ends_at as ends from app.order_lines lines join app.course_access access on access.line_id = lines.id where order_id = $1 order by position", [page!.orderId]);
    expect(lines.map(({ price }) => price)).toEqual([6_634, 3_367]);
    for (const { ends } of lines) expect(ends.toISOString()).toBe(known!.paidUntil);
    expect(await refusal(subscribe(who, plan))).toBe("CONFLICT");
    // The plan costs more now, and this student still has the price they agreed to.
    const { id, ...rest } = plan;
    await finance.browser.send("PUT /managed-plans/[id]", { ...rest, priceCents: 99_900, isOpen: false }, { id });
    expect((await mine(who))[0]).toMatchObject({ priceCents: 10_001, state: "active" });
    const { items } = await read(managedSubscriptionsResponseSchema, finance.browser, "GET /managed-subscriptions", undefined, { query: "?limit=100" });
    expect(items.find((item) => item.id === known!.id)).toMatchObject({ canCancel: false, learner: { id: who.id } });
  });

  it("starts again when the first page was left, and only the newer page counts", async () => {
    const who = await person();
    const plan = await openPlan();
    const first = paymentPageSchema.parse(await (await subscribe(who, plan)).json());
    const second = paymentPageSchema.parse(await (await subscribe(who, plan)).json());
    expect(second.orderId).not.toBe(first.orderId);
    await say(messageAbout(second.url, "paid"));
    // Money for the first arrives all the same. Finance decides, and there is no second subscription.
    await say(messageAbout(first.url, "paid"));
    expect((await mine(who)).map(({ state }) => state)).toEqual(["active", "ended"]);
    expect(await server.sql("select review_reason from app.payments where order_id = $1", [first.orderId])).toEqual([{ review_reason: "orderEnded" }]);
  });

  it("charges a renewal once, however often the server wakes and the company repeats itself", async () => {
    const who = await person();
    const { id, paidUntil } = await subscribed(who, await openPlan());
    // Something else waits in the cart at the same time.
    await who.browser.send("PUT /cart/items/[id]", { list: "items", batches: [] }, { id: await publicCourse(server), query: "?locale=en" });
    const cart = await read(cartSchema, who.browser, "GET /cart", undefined, { query: "?locale=en" });
    expect((await who.browser.send("POST /checkout", { quote: cart.quote, locale: "en" })).status).toBe(201);
    await run();
    expect(company.charged).toEqual([]);
    await due(id);
    await Promise.all([run(), run(), run()]);
    await due(id);
    await run();
    expect(company.charged).toHaveLength(1);
    const [charge] = company.charged;
    expect(charge).toMatchObject({ amountCents: 10_001, currency: "HKD", agreement: expect.stringMatching(/^simulated-/) });
    expect((await read(cartSchema, who.browser, "GET /cart", undefined, { query: "?locale=en" })).unpaidOrderId).not.toBeNull();
    const paid = about(charge!, "paid");
    await Promise.all([say(paid), say(paid)]);
    await say(about(charge!, "paid"));
    expect((await ordersOf(id)).map(({ state, total }) => [state, total])).toEqual([["paid", 10_001], ["paid", 10_001]]);
    expect(await server.sql("select sum(amount_cents)::int as sum from app.ledger_entries join app.orders on orders.id = order_id where subscription_id = $1", [id])).toEqual([{ sum: 20_002 }]);
    const [known] = await mine(who);
    expect(known!.state).toBe("active");
    expect((Date.parse(known!.paidUntil!) - Date.parse(paidUntil!)) / day).toBeGreaterThanOrEqual(28);
    await run();
    expect(company.charged).toHaveLength(1);
  });

  it("asks for the same payment again when the company did not answer", async () => {
    const who = await person();
    const { id } = await subscribed(who, await openPlan());
    company.isDown = true;
    await due(id);
    await run();
    await run();
    await due(id);
    company.isDown = false;
    await run();
    expect(company.charged.map(({ paymentId }) => paymentId)).toEqual([company.charged[0]!.paymentId, company.charged[0]!.paymentId]);
    expect(await ordersOf(id)).toHaveLength(2);
    // Meanwhile nobody can pay the same order on a page as well.
    const [order] = await server.sql<{ id: string }>("select id from app.orders where subscription_id = $1 and state = 'awaitingPayment'", [id]);
    expect(await refusal(who.browser.send("POST /orders/[id]/pay", undefined, { id: order!.id }))).toBe("CONFLICT");
  });

  it("tries a failed charge three times, and ends with what was paid", async () => {
    const [who, other] = [await person(), await person()];
    const plan = await openPlan();
    const { id, paidUntil } = await subscribed(who, plan);
    for (let tries = 1; tries <= 3; tries += 1) {
      await due(id);
      await run();
      expect(company.charged).toHaveLength(tries);
      await say(about(company.charged.at(-1)!, "failed"));
      expect((await mine(who))[0]).toMatchObject({ state: "paymentFailed", paidUntil });
    }
    expect((await ordersOf(id)).map(({ state }) => state)).toEqual(["paid", "cancelled"]);
    await run();
    expect(company.charged).toHaveLength(3);
    expect(await activeCourses(who)).toBe(2);
    await pass(id, 40);
    expect((await mine(who))[0]).toMatchObject({ state: "ended", renewsAt: null, canCancel: false });
    // One that works the second time goes on.
    const second = await subscribed(other, plan);
    await due(second.id);
    await run();
    await say(about(company.charged.at(-1)!, "failed"));
    await due(second.id);
    await run();
    await say(about(company.charged.at(-1)!, "paid"));
    expect((await mine(other))[0]!.state).toBe("active");
    expect((await ordersOf(second.id)).map(({ state }) => state)).toEqual(["paid", "paid"]);
  });

  it("is never charged for a time long after it ended", async () => {
    const who = await person();
    const { id } = await subscribed(who, await openPlan());
    await pass(id, 60);
    await run();
    expect(company.charged).toEqual([]);
    expect((await mine(who))[0]!.state).toBe("ended");
    // That was no pause, so nobody is told that it was.
    expect(await server.sql("select from app.notifications where person_id = $1 and kind = 'subscriptionEnded'", [who.id])).toEqual([]);
  });

  it("names no day of renewal once the paid time is over, and then ends at once when cancelled", async () => {
    const who = await person();
    const { id, paidUntil } = await subscribed(who, await openPlan());
    await pass(id, Math.ceil((Date.parse(paidUntil!) - Date.now()) / day));
    await run();
    // The company was asked, and has not answered.
    expect(company.charged).toHaveLength(1);
    expect((await mine(who))[0]).toMatchObject({ state: "active", renewsAt: null, canCancel: true });
    expect((await read(managedSubscriptionsResponseSchema, finance.browser, "GET /managed-subscriptions", undefined, { query: "?limit=100" })).items.find((one) => one.id === id)).toMatchObject({ state: "active", renewsAt: null });
    expect(subscriptionSchema.parse(await (await cancel(who, id)).json())).toMatchObject({ state: "ended", canCancel: false });
  });

  it("charges nobody who is blocked, and goes on if they are let in again in time", async () => {
    const [back, gone] = [await person(), await person()];
    const plan = await openPlan();
    const [first, second] = [await subscribed(back, plan), await subscribed(gone, plan)];
    const block = (who: Person, isBlocked: boolean) =>
      server.sql("insert into app.learner_states (person_id, blocked_at) values ($1, case when $2 then now() end) on conflict (person_id) do update set blocked_at = excluded.blocked_at", [who.id, isBlocked]);
    for (const who of [back, gone]) await block(who, true);
    for (const { id } of [first, second]) await due(id);
    await run();
    expect(company.charged).toEqual([]);
    expect(await ordersOf(first.id)).toHaveLength(1);
    await block(back, false);
    await due(first.id);
    await run();
    expect(company.charged).toHaveLength(1);
    await say(about(company.charged[0]!, "paid"));
    expect((await mine(back))[0]!.state).toBe("active");
    await pass(second.id, 60);
    await run();
    expect(company.charged).toHaveLength(1);
    expect(await server.sql("select ended_at is not null as ended, charge_at from app.subscriptions where id = $1", [second.id])).toEqual([{ ended: true, charge_at: null }]);
  });

  it("is not renewed while sales are paused, finishes what was started, and goes on afterwards", async () => {
    vi.stubEnv("LAUNCH_GATE", "true");
    const pause = (isPaused: boolean) => server.sql("update app.launch set is_paused = $1", [isPaused]);
    await server.sql("update app.launch set stage = 'open', course_id = $1, most_learners = 1, starts_on = '2026-01-01', ends_on = '2026-01-02', purpose = 'Made up'", [courses[0]]);
    try {
      const [waits, started, late, failed, drop] = [await person(), await person(), await person(), await person(), await person()];
      const plan = await openPlan();
      const [first, second, third, dropped] = [await subscribed(waits, plan), await subscribed(started, plan), await subscribed(late, plan), await subscribed(drop, plan)];
      company.isDown = true;
      await due(second.id);
      await run();
      company.isDown = false;
      const [{ paymentId }] = company.charged.splice(0) as [ChargeRequest];

      await pause(true);
      for (const { id } of [first, second, third]) await due(id);
      await run();
      // Only the one whose payment was started before the pause is asked for again.
      expect(company.charged.map((charge) => charge.paymentId)).toEqual([paymentId]);
      await say(about(company.charged.splice(0)[0]!, "paid"));
      expect([await ordersOf(first.id), await ordersOf(second.id)]).toMatchObject([[{ state: "paid" }], [{ state: "paid" }, { state: "paid" }]]);
      expect((await mine(waits))[0]).toMatchObject({ state: "active", renewsAt: null });
      // Its paid time ends, and it says so. Cancelling ends it at once.
      await pass(dropped.id, Math.ceil((Date.parse(dropped.paidUntil!) - Date.now()) / day));
      await run();
      expect((await mine(drop))[0]).toMatchObject({ state: "held", renewsAt: null, canCancel: true });
      expect((await read(managedSubscriptionsResponseSchema, finance.browser, "GET /managed-subscriptions", undefined, { query: "?limit=100" })).items.find(({ id }) => id === dropped.id)).toMatchObject({ state: "held", renewsAt: null, canCancel: false });
      // The access of a period ends with it.
      expect(await server.sql("select from app.course_access where person_id = $1 and ends_at > $2::timestamptz", [drop.id, dropped.paidUntil])).toEqual([]);
      expect(subscriptionSchema.parse(await (await cancel(drop, dropped.id)).json())).toMatchObject({ state: "ended", canCancel: false });

      // One that waits for too long ends, and only its student is told, once and in their language.
      await pass(third.id, 60);
      await run();
      await run();
      expect((await mine(late))[0]).toMatchObject({ state: "ended" });
      const ends = async (who: Person, locale: string) =>
        (await read(notificationsResponseSchema, who.browser, "GET /notifications", undefined, { query: `?locale=${locale}` })).items.map(({ notice }) => notice).filter(({ kind }) => kind === "subscriptionEnded");
      expect(await ends(late, "en")).toEqual([{ kind: "subscriptionEnded", reason: "paused", title: title.en }]);
      expect(await ends(late, "zh-HK")).toEqual([{ kind: "subscriptionEnded", reason: "paused", title: title["zh-HK"] }]);
      expect(await ends(waits, "en")).toEqual([]);
      const { runJobs } = await import("../../src/server/jobs/run");
      await runJobs();
      const [{ email }] = (await server.sql<{ email: string }>("select email from identity.users where id = $1", [late.id])) as [{ email: string }];
      await vi.waitFor(() => expect(readSimulatedMessages(server.messages, email).filter(({ kind }) => kind === "subscriptionEnded")).toMatchObject([{ reason: "paused", title: title.en, language: "en" }]));
      expect((await cancel(waits, first.id)).status).toBe(200);

      // A payment that failed is not tried again in a pause either.
      await pause(false);
      const { id } = await subscribed(failed, plan);
      await due(id);
      await run();
      await say(about(company.charged.splice(0)[0]!, "failed"));
      await pause(true);
      await due(id);
      await run();
      expect(company.charged).toEqual([]);
      expect((await mine(failed))[0]).toMatchObject({ state: "paymentFailed", renewsAt: null, canCancel: true });
      await pause(false);
      await due(id);
      await run();
      expect(company.charged).toHaveLength(1);
      await say(about(company.charged[0]!, "paid"));
      expect((await mine(failed))[0]).toMatchObject({ state: "active" });

      // A pause that is over is not the reason for an end later on, and neither is one before a payment on a page.
      const [slow, onPage] = [await person(), await person()];
      const [fourth, fifth] = [await subscribed(slow, plan), await subscribed(onPage, plan)];
      const heldAt = async (subscription: string) => (await server.sql<{ held_at: Date | null }>("select held_at from app.subscriptions where id = $1", [subscription]))[0]!.held_at;
      company.charged.splice(0);
      await due(fifth.id);
      await run();
      await say(about(company.charged.splice(0)[0]!, "failed"));
      await pause(true);
      for (const subscription of [fourth.id, fifth.id]) await due(subscription);
      await run();
      expect([await heldAt(fourth.id), await heldAt(fifth.id)]).toEqual([expect.any(Date), expect.any(Date)]);
      await pause(false);
      const [order] = await server.sql<{ id: string }>("select id from app.orders where subscription_id = $1 and state = 'awaitingPayment'", [fifth.id]);
      const { url } = paymentPageSchema.parse(await (await onPage.browser.send("POST /orders/[id]/pay", undefined, { id: order!.id })).json());
      await say(messageAbout(url, "paid"));
      expect((await mine(onPage))[0]).toMatchObject({ state: "active" });
      expect(await heldAt(fifth.id)).toBeNull();
      // Subscriptions are switched off for a while, so nothing is charged although sales are open.
      vi.stubEnv("SUBSCRIPTIONS", "");
      await due(fourth.id);
      await run();
      expect(await heldAt(fourth.id)).toBeNull();
      vi.stubEnv("SUBSCRIPTIONS", "true");
      await pass(fourth.id, 60);
      await run();
      expect((await mine(slow))[0]).toMatchObject({ state: "ended" });
      expect(await ends(slow, "en")).toEqual([]);
      company.charged.splice(0);

      // Where the stage closes nothing, a pause does not either.
      await pause(true);
      vi.stubEnv("LAUNCH_GATE", "");
      await due(id);
      await run();
      expect(company.charged).toHaveLength(1);
    } finally {
      vi.stubEnv("LAUNCH_GATE", "");
      await server.sql("update app.launch set stage = 'building', is_paused = false, course_id = null, most_learners = null, starts_on = null, ends_on = null, purpose = null");
    }
  });

  it("is cancelled in one step, keeps what is paid, and is not charged again", async () => {
    const [who, other] = [await person(), await person()];
    const plan = await openPlan();
    const { id, paidUntil } = await subscribed(who, plan);
    expect(await refusal(cancel(other, id))).toBe("NOT_FOUND");
    // An old version, and twice at once.
    for (const response of await Promise.all([cancel(who, id), cancel(who, id)])) expect(subscriptionSchema.parse(await response.json())).toMatchObject({ state: "ending", paidUntil, renewsAt: null, canCancel: false });
    await run();
    expect([company.charged, await activeCourses(who)]).toEqual([[], 2]);
    expect(await refusal(subscribe(who, plan))).toBe("CONFLICT");
    await pass(id, 40);
    expect((await mine(who))[0]!.state).toBe("ended");
    expect((await subscribe(who, plan)).status).toBe(201);
    // Before the first payment, there is nothing to keep.
    const waiting = (await mine(who))[0]!;
    expect(subscriptionSchema.parse(await (await cancel(who, waiting.id)).json()).state).toBe("ended");
  });

  it("gives the period for money that was already on its way when it was cancelled", async () => {
    const who = await person();
    const { id, paidUntil } = await subscribed(who, await openPlan());
    await due(id);
    await run();
    expect(subscriptionSchema.parse(await (await cancel(who, id)).json()).state).toBe("ending");
    await say(about(company.charged[0]!, "paid"));
    const [known] = await mine(who);
    expect(known!.state).toBe("ending");
    expect(Date.parse(known!.paidUntil!)).toBeGreaterThan(Date.parse(paidUntil!));
    expect(await server.sql("select charge_at from app.subscriptions where id = $1", [id])).toEqual([{ charge_at: null }]);
  });

  it("ends when its money went back", async () => {
    const who = await person();
    const { orderId } = await subscribed(who, await openPlan());
    await refundAll(orderId);
    expect((await mine(who))[0]).toMatchObject({ state: "ended" });
    await run();
    expect(company.charged).toEqual([]);
  });

  it("counts months by the calendar", async () => {
    const ends = await server.sql<{ at: Date }>("select app.period_end('2027-01-31 10:00+08', 'month', months) as at from generate_series(1, 3) months");
    expect(ends.map(({ at }) => at.toISOString())).toEqual(["2027-02-28T02:00:00.000Z", "2027-03-31T02:00:00.000Z", "2027-04-30T02:00:00.000Z"]);
  });
});

describe("a referral", () => {
  const buy = async (who: Person, code: string) => {
    const course = await publicCourse(server);
    await who.browser.send("PUT /cart/items/[id]", { list: "items", batches: [] }, { id: course, query: "?locale=en" });
    const cart = await read(cartSchema, who.browser, "PUT /cart/coupon", { code }, { query: "?locale=en" });
    return { cart, pay: async () => {
      const { url, orderId } = await read(paymentPageSchema, who.browser, "POST /checkout", { quote: cart.quote, locale: "en" });
      await say(messageAbout(url, "paid"));
      return orderId;
    } };
  };
  const referral = ({ browser }: Person) => read(referralSchema, browser, "GET /referral");
  const reward = async () => (await import("../../src/server/finance/offers")).rewardReferrals();
  const later = (order: string) => server.sql("alter table app.orders disable trigger fixed").then(() => server.sql("update app.orders set paid_at = paid_at - interval '15 days' where id = $1", [order])).then(() => server.sql("alter table app.orders enable trigger fixed"));

  it("gives a friend something off the first order, and the student one coupon later", async () => {
    const [who, friend, third] = [await person(), await person(), await person()];
    const [first, again] = await Promise.all([referral(who), referral(who)]);
    expect(again).toEqual(first);
    expect(first).toMatchObject({ used: 0, waiting: 0, coupons: [] });
    expect((await buy(who, first.code)).cart).toMatchObject({ discountCents: 0, coupon: { problem: "notValid" } });
    const bought = await buy(friend, first.code);
    expect(bought.cart).toMatchObject({ discountCents: 5_000, coupon: { problem: null } });
    const order = await bought.pay();
    expect(await referral(who)).toMatchObject({ used: 1, waiting: 1, coupons: [] });
    await reward();
    expect((await referral(who)).coupons).toEqual([]);
    await later(order);
    await Promise.all([reward(), reward()]);
    const after = await referral(who);
    expect(after).toMatchObject({ used: 1, waiting: 0, coupons: [{ amountCents: 5_000, isUsed: false }] });
    expect(JSON.stringify(after)).not.toContain(friend.id);
    // Not a first order any more, and the reward is only for whom it was given.
    const own = after.coupons[0]!.code;
    expect((await buy(friend, first.code)).cart.coupon).toMatchObject({ problem: "notValid" });
    expect((await buy(third, own)).cart.coupon).toMatchObject({ problem: "notValid" });
    const spent = await buy(who, own);
    expect(spent.cart.coupon).toMatchObject({ problem: null });
    await spent.pay();
    expect((await referral(who)).coupons[0]!.isUsed).toBe(true);
    // Marketing keeps their own list.
    await coupon(server, "OF-MARKETING");
    const list = await (await marketing.browser.send("GET /coupons", undefined, { query: "?limit=100" })).text();
    expect(list).toContain("OF-MARKETING");
    for (const code of [first.code, own]) expect(list).not.toContain(code);
  });

  it("gives nothing when the friend got the money back", async () => {
    const [who, friend] = [await person(), await person()];
    const order = await (await buy(friend, (await referral(who)).code)).pay();
    await refundAll(order);
    await later(order);
    await reward();
    expect(await referral(who)).toMatchObject({ used: 1, waiting: 0, coupons: [] });
  });
});
