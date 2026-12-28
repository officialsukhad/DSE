import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsResponseSchema, orderSchema, paymentPageSchema } from "../../src/contracts/commerce";
import { managedOrderSchema, managedRefundSchema, managedRefundsResponseSchema } from "../../src/contracts/commerce-staff";
import { earningsResponseSchema, financeReportSchema, offerOptionsSchema } from "../../src/contracts/finance";
import {
  courseGroupSchema, courseGroupsResponseSchema, courseInvitationSchema, courseInvitationsResponseSchema, giftSchema, giftsResponseSchema, groupMemberSchema, groupMembersResponseSchema, managedGroupSchema,
  managedGroupsResponseSchema, placeQuoteSchema, type CourseGroup, type Gift, type ManagedGroup,
} from "../../src/contracts/group-orders";
import { playbackSchema, refundUsageSchema } from "../../src/contracts/learning";
import { readSimulatedMessages } from "../support/simulated-messages";
import { messageAbout, messageAboutDispute, messageAboutRefund, signatureOf } from "../support/simulated-payments";
import { run } from "./background";
import { Browser, origin, registerFully, startServer, type TestServer } from "./browser";
import { addVideo, lessonsOf, mp4, publishWith, startCourse } from "./learning-records";
import { publicBatch, publicCourse, publishRefundTerms, together } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

const secret = "made-up-secret-for-tests-made-up-secret";
const price = 60_000;
let server: TestServer;
let finance: Staff;
let admin: Staff;
let support: Staff;
let tutor: Staff;
let course: string;
let count = 0;

beforeAll(async () => {
  server = await startServer();
  await publishRefundTerms(server);
  await together(server, async (client) => {
    await client.query("set local session_replication_role = replica");
    await client.query(`update app.content_versions set content = content || '{"summary": {"en": "Made-up terms", "zh-HK": "虛構條款"}}' where item_id = (select id from app.content_items where kind = 'pages' and slug = 'refunds')`);
  });
  finance = await staffMember(server, "places-finance@example.invalid", "finance");
  admin = await staffMember(server, "places-admin@example.invalid", "admin");
  support = await staffMember(server, "places-support@example.invalid", "support");
  tutor = await staffMember(server, "places-tutor@example.invalid", "tutor");
  course = await publicCourse(server, { price: { amountCents: price, currency: "HKD" }, accessDays: 100 });
});
afterAll(() => server?.stop());
beforeEach(async () => {
  for (const name of ["GIFTS", "GROUP_PLACES", "SCHOOL_LICENCES"]) vi.stubEnv(name, "true");
  await server.sql("delete from identity.attempts");
  // Every person here registers with an email, and a day has only so many.
  await server.sql("delete from identity.sent_emails");
  await refreshProof(server);
});

interface Person { readonly browser: Browser; readonly id: string; readonly email: string }
const newEmail = () => `places-${++count}@example.invalid`;
async function person(email = newEmail()): Promise<Person> {
  return { browser: await registerFully(server, email), email, id: await idOf(server, email) };
}
const hongKongDay = (days = 0) => new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
const quote = ({ browser }: Person, body: object) => browser.send("POST /place-quotes", body);
const letters = (email: string) => readSimulatedMessages(server.messages, email).filter(({ kind }) => kind === "courseWaiting");
/** Each request wakes the jobs too, so an email can be on its way already. */
async function sent(most: number, ...emails: string[]): Promise<void> {
  await run();
  await vi.waitFor(() => expect(emails.map((email) => letters(email).length)).toEqual(emails.map(() => most)));
}
const notices = async ({ browser }: Person) => (await read(notificationsResponseSchema, browser, "GET /notifications", undefined, { query: "?locale=en" })).items.map(({ notice }) => notice);
/** What the person has now, longest first. */
const access = ({ id }: Person) =>
  server.sql<{ courseId: string; source: string; days: number; endedBy: string | null; wait: number }>(
    `select course_id as "courseId", source, round(extract(epoch from ends_at - starts_at) / 86400)::integer as days, ended_by as "endedBy", round(extract(epoch from starts_at - now()) / 86400)::integer as wait
      from app.course_access where person_id = $1 order by starts_at, course_id`, [id]);

async function say(message: object): Promise<void> {
  const body = JSON.stringify(message);
  const { POST } = await import("../../src/app/api/v1/payment-messages/route");
  expect((await POST(new Request(`${origin}/api/v1/payment-messages`, { method: "POST", body, headers: signatureOf(body, secret) }))).status).toBe(200);
}

async function giftBody(giver: Person, email: string, changes: object = {}) {
  const { quote: agreed } = placeQuoteSchema.parse(await (await quote(giver, { kind: "gift", courseId: course })).json());
  return { quote: agreed, courseId: course, email, message: "Good luck!", agreesToTerms: true, ...changes };
}
async function startGift(giver: Person, email: string, changes: object = {}) {
  const response = await giver.browser.send("POST /gifts", await giftBody(giver, email, changes));
  expect(response.status).toBe(201);
  return paymentPageSchema.parse(await response.json());
}
const gifts = async ({ browser }: Person) => (await read(giftsResponseSchema, browser, "GET /gifts")).items;
async function paidGift(giver: Person, email: string): Promise<Gift & { orderId: string; url: string }> {
  const { url, orderId } = await startGift(giver, email);
  await say(messageAbout(url, "paid"));
  return { ...(await gifts(giver)).find(({ order }) => order?.id === orderId)!, orderId, url };
}
const waiting = async ({ browser }: Person) => (await read(courseInvitationsResponseSchema, browser, "GET /course-invitations")).items;
const answer = ({ browser }: Person, { id, version }: { id: string; version: number }, given: "accept" | "decline" = "accept", key?: string) =>
  browser.send("POST /course-invitations/[id]/answer", { version, answer: given }, { id, key });
const cancel = ({ browser }: Person, { id, version }: { id: string; version: number }) => browser.send("POST /gifts/[id]/cancel", { version }, { id });

async function paidGroup(owner: Person, places = 5, courseId = course): Promise<CourseGroup & { orderId: string; url: string }> {
  const { quote: agreed } = placeQuoteSchema.parse(await (await quote(owner, { kind: "group", courseId, places })).json());
  const { url, orderId } = await read(paymentPageSchema, owner.browser, "POST /course-groups", { quote: agreed, courseId, places, name: "Study friends", agreesToTerms: true });
  await say(messageAbout(url, "paid"));
  const group = (await read(courseGroupsResponseSchema, owner.browser, "GET /course-groups")).items[0]!;
  return { ...group, orderId, url };
}
const groupNow = ({ browser }: Person, id: string) => read(courseGroupSchema, browser, "GET /course-groups/[id]", undefined, { id });
const invite = ({ browser }: Person, { id, version }: { id: string; version: number }, emails: string[], key?: string) =>
  browser.send("POST /course-groups/[id]/members", { version, emails }, { id, key });
const members = async ({ browser }: Person, id: string) => (await read(groupMembersResponseSchema, browser, "GET /course-groups/[id]/members", undefined, { id, query: "?limit=100" })).items;

/** Another person agrees, and the company pays back what is asked: everything, unless an amount is given. */
async function refund(orderId: string, amount?: number): Promise<void> {
  const [line] = await server.sql<{ lineId: string; amountCents: number }>('select id as "lineId", paid_cents as "amountCents" from app.order_lines where order_id = $1', [orderId]);
  const lines = [{ ...line!, amountCents: amount ?? line!.amountCents }];
  const { id, version } = await read(managedRefundSchema, finance.browser, "POST /managed-refunds", { orderId, lines, note: "Agreed", message: null });
  await read(managedRefundSchema, admin.browser, "POST /managed-refunds/[id]/actions", { action: "confirm", version, note: "Agreed" }, { id });
  await say(messageAboutRefund(id, lines[0]!.amountCents, "succeeded"));
}
/** The days of an invitation or a group pass. Its last day is looked at each time. */
const lateNow = (table: "course_invitations" | "course_groups", id: string) =>
  server.sql(`update app.${table} set accept_by = app.today_in_hong_kong() - 1 where id = $1`, [id]);

const licenceBody = (contactEmail: string, changes: object = {}) => ({
  name: "Made-up School", courses: [{ courseId: course, cents: 90_000 }], places: 3, startsOn: hongKongDay(), endsOn: hongKongDay(30), agreement: "MADE-UP-1", contactEmail, reason: "Agreed on paper", ...changes,
});
const addLicence = (body: object, staff = finance, key?: string) => staff.browser.send("POST /managed-groups", body, { key });
const act = ({ group: { id, version } }: ManagedGroup, action: object, staff = finance, key?: string) => staff.browser.send("POST /managed-groups/[id]/actions", { version, ...action }, { id, key });
const confirmPayment = (paidOn = hongKongDay(), bankReference = `BANK-${randomUUID()}`) => ({ action: "confirmPayment", paidOn, bankReference });
async function paidLicence(contact: string, changes: object = {}, paidOn?: string): Promise<ManagedGroup> {
  const made = managedGroupSchema.parse(await (await addLicence(licenceBody(contact, changes))).json());
  const response = await act(made, confirmPayment(paidOn));
  expect(response.status).toBe(200);
  return managedGroupSchema.parse(await response.json());
}

describe("while they are off", () => {
  it("refuses every request, and says so to the pages", async () => {
    const who = await person();
    for (const name of ["GIFTS", "GROUP_PLACES", "SCHOOL_LICENCES"]) vi.stubEnv(name, "");
    expect(await read(offerOptionsSchema, new Browser(), "GET /offer-options")).toMatchObject({ gifts: false, groups: false, schoolLicences: false });
    const [id, memberId] = [randomUUID(), randomUUID()];
    for (const response of [
      quote(who, { kind: "gift", courseId: course }), quote(who, { kind: "group", courseId: course, places: 2 }), who.browser.send("GET /gifts"),
      who.browser.send("POST /gifts", { quote: "x", courseId: course, email: "a@example.invalid", message: null, agreesToTerms: true }), cancel(who, { id, version: 1 }),
      who.browser.send("GET /course-invitations"), answer(who, { id, version: 1 }), who.browser.send("GET /course-groups"), who.browser.send("GET /course-groups/[id]", undefined, { id }),
      who.browser.send("POST /course-groups", { quote: "x", courseId: course, places: 2, name: "x", agreesToTerms: true }), who.browser.send("GET /course-groups/[id]/members", undefined, { id }),
      invite(who, { id, version: 1 }, ["a@example.invalid"]), who.browser.send("POST /course-groups/[id]/members/[memberId]/remove", { version: 1 }, { id, parts: { memberId } }),
      finance.browser.send("GET /managed-groups"), addLicence(licenceBody("a@example.invalid")), finance.browser.send("POST /managed-groups/[id]/actions", { action: "end", version: 1, reason: "x" }, { id }),
    ]) expect(await refusal(response)).toBe("FEATURE_UNAVAILABLE");
    vi.stubEnv("GIFTS", "true");
    expect(await read(offerOptionsSchema, new Browser(), "GET /offer-options")).toMatchObject({ gifts: true, groups: false, schoolLicences: false });
    expect(await refusal(quote(who, { kind: "group", courseId: course, places: 2 }))).toBe("FEATURE_UNAVAILABLE");
  });
});

describe("the price before paying", () => {
  it("is for one open course, and saves nothing", async () => {
    const who = await person();
    expect(placeQuoteSchema.parse(await (await quote(who, { kind: "gift", courseId: course })).json())).toMatchObject({ course: { id: course }, places: 1, eachCents: price, totalCents: price, accessDays: 100, acceptBy: hongKongDay(60) });
    expect(placeQuoteSchema.parse(await (await quote(who, { kind: "group", courseId: course, places: 7 })).json())).toMatchObject({ places: 7, totalCents: 7 * price, acceptBy: hongKongDay(180) });
    const [withBatches, part, dear] = [await publicCourse(server), await publicCourse(server), await publicCourse(server, { price: { amountCents: 10_000_000, currency: "HKD" } })];
    await publicBatch(server, withBatches);
    const bundle = await publicCourse(server, { type: "bundle", bundledCourseIds: [course, part] } as never);
    for (const courseId of [withBatches, bundle, randomUUID()]) expect(await refusal(quote(who, { kind: "gift", courseId }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(quote(who, { kind: "group", courseId: dear, places: 21 }))).toBe("VALIDATION_FAILED, places OUT_OF_RANGE");
    expect(await server.sql("select from app.orders where person_id = $1", [who.id])).toHaveLength(0);
  });

  it("is agreed to as it was shown, by that person", async () => {
    const [who, other] = [await person(), await person()];
    const body = await giftBody(who, "friend@example.invalid");
    expect(await refusal(other.browser.send("POST /gifts", body))).toBe("CONFLICT");
    const cheap = await publicCourse(server);
    expect(await refusal(who.browser.send("POST /gifts", { ...body, courseId: cheap }))).toBe("CONFLICT");
    // The price changes in between.
    const { quote: old } = placeQuoteSchema.parse(await (await quote(who, { kind: "gift", courseId: cheap })).json());
    await together(server, async (client) => {
      await client.query("set local session_replication_role = replica");
      await client.query("update app.course_versions set content = jsonb_set(content, '{price,amountCents}', '99000') where course_id = $1", [cheap]);
    });
    expect(await refusal(who.browser.send("POST /gifts", { ...body, quote: old, courseId: cheap }))).toBe("CONFLICT");
    expect(await gifts(who)).toEqual([]);
  });
});

describe("the stage of the launch", () => {
  it("closes gifts and places until the site is open for everybody", async () => {
    const who = await person();
    const body = await giftBody(who, "friend@example.invalid");
    vi.stubEnv("LAUNCH_GATE", "true");
    try {
      for (const kind of [{ kind: "gift" }, { kind: "group", places: 2 }]) expect(await refusal(quote(who, { ...kind, courseId: course }))).toBe("FEATURE_UNAVAILABLE");
      expect(await refusal(who.browser.send("POST /gifts", body))).toBe("FEATURE_UNAVAILABLE");
    } finally {
      vi.stubEnv("LAUNCH_GATE", "");
    }
    expect(await gifts(who)).toEqual([]);
  });
});

describe("a gift", () => {
  it("is one order, one email and one access, and the giver never gets any", async () => {
    const [giver, friend] = [await person(), await person()];
    const body = await giftBody(giver, friend.email.toUpperCase());
    const key = randomUUID();
    const replies = await Promise.all([giver.browser.send("POST /gifts", body, { key }), giver.browser.send("POST /gifts", body, { key })]);
    const [page, again] = await Promise.all(replies.map(async (reply) => paymentPageSchema.parse(await reply.json())));
    expect(again).toEqual(page);
    const { url, orderId } = page!;
    expect(await gifts(giver)).toMatchObject([{ state: "awaitingPayment", email: friend.email.toUpperCase(), canCancel: false, totalCents: price, order: { id: orderId } }]);
    // Nothing is sent, and nobody sees it, before the money is there.
    await run();
    expect([letters(friend.email), await waiting(friend)]).toEqual([[], []]);

    await Promise.all([say(messageAbout(url, "paid")), say(messageAbout(url, "paid"))]);
    await say(messageAbout(url, "paid"));
    await sent(1, friend.email);
    expect(JSON.stringify(letters(friend.email))).not.toMatch(/Tai Man|Good luck|Algebra/);
    expect((await notices(friend)).filter(({ kind }) => kind === "courseWaiting")).toEqual([{ kind: "courseWaiting", from: "gift" }]);
    expect(await access(giver)).toEqual([]);
    expect(await read(orderSchema, giver.browser, "GET /orders/[id]", undefined, { id: orderId, query: "?locale=en" })).toMatchObject({ state: "paid", purpose: "gift", lines: [{ canAskRefund: false }], receipts: [{ kind: "receipt" }] });
    expect(await read(managedOrderSchema, finance.browser, "GET /managed-orders/[id]", undefined, { id: orderId })).toMatchObject({ purpose: "gift", access: [], ledger: [{ kind: "payment", amountCents: price }] });

    const [invitation] = await waiting(friend);
    expect(invitation).toMatchObject({ kind: "gift", from: "Tai Man Chan", message: "Good luck!", courses: [{ id: course }], accessDays: 100, endsOn: null, acceptBy: hongKongDay(60), state: "waiting", alreadyHasIt: false });
    // Only for its email.
    expect(await refusal(answer(await person(), invitation!))).toBe("NOT_FOUND");
    expect(await refusal(answer(giver, invitation!))).toBe("NOT_FOUND");
    const answers = await Promise.all([answer(friend, invitation!), answer(friend, invitation!)]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(courseInvitationSchema.parse(await answers[0]!.json())).toMatchObject({ state: "accepted", alreadyHasIt: true });
    expect(await access(friend)).toMatchObject([{ courseId: course, source: "gift", days: 100, endedBy: null, wait: 0 }]);
    expect(await refusal(answer(friend, { ...invitation!, version: 99 }, "decline"))).toBe("CONFLICT");
    expect(await gifts(giver)).toMatchObject([{ state: "accepted", canCancel: false }]);
    expect(await access(giver)).toEqual([]);
    expect((await notices(giver)).filter(({ kind }) => kind === "giftAnswered")).toMatchObject([{ answer: "accepted" }]);
    // The health page does not take it for a paid order that gave nothing.
    const [{ lacks }] = (await server.sql<{ lacks: boolean }>("select app.lacks_access($1) as lacks", [orderId])) as [{ lacks: boolean }];
    expect(lacks).toBe(false);
  });

  it("adds its days after those that the person has", async () => {
    const [giver, friend] = [await person(), await person()];
    for (const place of [0, 100]) {
      await paidGift(giver, friend.email);
      const next = (await waiting(friend)).find(({ state }) => state === "waiting")!;
      expect(next.alreadyHasIt).toBe(place > 0);
      expect((await answer(friend, next)).status).toBe(200);
    }
    expect(await access(friend)).toMatchObject([{ days: 100, wait: 0 }, { days: 100, wait: 100 }]);
  });

  it("is not for oneself, also after changing one's email", async () => {
    const giver = await person();
    expect(await refusal(giver.browser.send("POST /gifts", await giftBody(giver, giver.email.toUpperCase())))).toBe("VALIDATION_FAILED, email INVALID_FORMAT");
    const later = newEmail();
    await paidGift(giver, later);
    await server.sql("update identity.users set email = $2 where id = $1", [giver.id, later]);
    expect(await refusal(answer(giver, (await waiting(giver))[0]!))).toBe("ACTION_FORBIDDEN");
    expect(await access(giver)).toEqual([]);
  });

  it("says the same whether or not the email has an account, and waits for one that is made later", async () => {
    const [giver, friend] = [await person(), await person()];
    const unknown = newEmail();
    const known = await paidGift(giver, friend.email);
    const other = await paidGift(giver, unknown);
    const same = (gift: Gift) => ({ ...gift, id: "", order: null, orderId: "", url: "", email: "", createdAt: "" });
    expect(same(other)).toEqual(same(known));
    await sent(1, friend.email, unknown);
    const newcomer = await person(unknown);
    await run();
    expect(await notices(newcomer)).toContainEqual({ kind: "courseWaiting", from: "gift" });
    expect(await waiting(newcomer)).toMatchObject([{ kind: "gift", state: "waiting" }]);
    expect((await answer(newcomer, (await waiting(newcomer))[0]!)).status).toBe(200);
  });

  it("that nobody wants, or that waited too long, is told to the giver once", async () => {
    const [giver, friend, slow] = [await person(), await person(), await person()];
    await paidGift(giver, friend.email);
    const late = await paidGift(giver, slow.email);
    expect(courseInvitationSchema.parse(await (await answer(friend, (await waiting(friend))[0]!, "decline")).json())).toMatchObject({ state: "declined" });
    await lateNow("course_invitations", late.id);
    // Its last day is looked at each time, without any job.
    expect(await waiting(slow)).toMatchObject([{ state: "expired" }]);
    expect(await refusal(answer(slow, (await waiting(slow))[0]!))).toBe("ACTION_FORBIDDEN");
    expect((await gifts(giver)).map(({ state, canCancel }) => [state, canCancel])).toEqual([["expired", true], ["declined", true]]);
    await run();
    await run();
    expect((await notices(giver)).filter(({ kind }) => kind === "giftAnswered").map((notice) => (notice as { answer: string }).answer).sort()).toEqual(["declined", "expired"]);
    await vi.waitFor(() => expect(readSimulatedMessages(server.messages, giver.email).filter(({ kind }) => kind === "giftAnswered")).toHaveLength(2));
    expect([await access(friend), await access(slow)]).toEqual([[], []]);
  });

  it("is taken back through a refund that Finance decides", async () => {
    const [giver, friend] = [await person(), await person()];
    const gift = await paidGift(giver, friend.email);
    const [invitation] = await waiting(friend);
    expect(await refusal(cancel(friend, gift))).toBe("NOT_FOUND");
    expect(giftSchema.parse(await (await cancel(giver, gift)).json())).toMatchObject({ state: "cancelled", canCancel: false });
    expect(await refusal(cancel(giver, gift))).toBe("CONFLICT");
    expect(await waiting(friend)).toMatchObject([{ state: "withdrawn" }]);
    expect(await refusal(answer(friend, (await waiting(friend))[0]!))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(answer(friend, invitation!))).toBe("CONFLICT");
    const asked = (await read(managedRefundsResponseSchema, finance.browser, "GET /managed-refunds", undefined, { query: "?limit=100" })).items.find(({ order }) => order.id === gift.orderId)!;
    expect(asked).toMatchObject({ state: "requested" });

    // Refused: it is there again.
    const { version } = await read(managedRefundSchema, finance.browser, "GET /managed-refunds/[id]", undefined, { id: asked.id });
    await read(managedRefundSchema, finance.browser, "POST /managed-refunds/[id]/actions", { action: "refuse", version, note: "Made up", message: "Made up" }, { id: asked.id });
    const [open] = await gifts(giver);
    expect(open).toMatchObject({ state: "waiting", canCancel: true });
    // Paid back in full: it is over for both.
    await refund(gift.orderId);
    expect(await gifts(giver)).toMatchObject([{ state: "cancelled", canCancel: false }]);
    expect(await waiting(friend)).toMatchObject([{ state: "withdrawn" }]);
    expect(await refusal(answer(friend, (await waiting(friend))[0]!))).toBe("ACTION_FORBIDDEN");
  });

  it("that was accepted ends with a full refund, and nothing else does", async () => {
    const [giver, friend] = [await person(), await person()];
    const first = await paidGift(giver, friend.email);
    await answer(friend, (await waiting(friend))[0]!);
    await paidGift(giver, friend.email);
    await answer(friend, (await waiting(friend)).find(({ state }) => state === "waiting")!);
    const now = (await gifts(giver)).find(({ id }) => id === first.id)!;
    expect(await refusal(cancel(giver, now))).toBe("ACTION_FORBIDDEN");
    await refund(first.orderId, 1_000);
    expect((await access(friend)).map(({ endedBy }) => endedBy)).toEqual([null, null]);
    await refund(first.orderId, price - 1_000);
    expect((await access(friend)).map(({ endedBy }) => endedBy)).toEqual(["refund", null]);
    expect((await gifts(giver)).map(({ state }) => state)).toEqual(["accepted", "cancelled"]);
  });

  it("is accepted or taken back, never both", async () => {
    const giver = await person();
    for (let round = 0; round < 6; round += 1) {
      const friend = await person();
      const gift = await paidGift(giver, friend.email);
      const [invitation] = await waiting(friend);
      const both = [() => answer(friend, invitation!), () => cancel(giver, gift)];
      const statuses = await Promise.all((round % 2 ? both.reverse() : both).map(async (send) => (await send()).status));
      expect(statuses.sort()).toEqual([200, 409]);
      const [{ asked }] = (await server.sql<{ asked: number }>("select count(*)::integer as asked from app.refunds where order_id = $1", [gift.orderId])) as [{ asked: number }];
      expect((await access(friend)).length + asked).toBe(1);
    }
  });

  it("ends when the payer has the money back through a dispute, also after staff moved it", async () => {
    const [giver, friend, other] = [await person(), await person(), await person()];
    const gift = await paidGift(giver, friend.email);
    await answer(friend, (await waiting(friend))[0]!);
    await together(server, (client) => client.query(
      `with old as (update app.course_access set withdrawn_at = clock_timestamp(), ended_by = 'transfer', version = version + 1 where person_id = $1 returning *)
        insert into app.course_access (person_id, course_id, source, from_id, starts_at, ends_at) select $2, course_id, 'transfer', id, starts_at, ends_at from old`, [friend.id, other.id]));
    const [payment] = await server.sql<{ id: string; reference: string }>("select id, reference from app.payments where order_id = $1 and buys_order", [gift.orderId]);
    await say(messageAboutDispute(payment!.id, "lost", { paymentReference: payment!.reference }));
    expect(await access(other)).toMatchObject([{ endedBy: "dispute" }]);
  });

  it("gives way to a checkout, like any unpaid order", async () => {
    const giver = await person();
    await startGift(giver, "first@example.invalid");
    await startGift(giver, "second@example.invalid");
    expect((await gifts(giver)).map(({ state, email }) => [email, state])).toEqual([["second@example.invalid", "awaitingPayment"], ["first@example.invalid", "cancelled"]]);
    expect(await server.sql("select from app.orders where person_id = $1 and state = 'awaitingPayment'", [giver.id])).toHaveLength(1);
  });
});

describe("a group", () => {
  it("never has more places than were paid for, also from two windows", async () => {
    const owner = await person();
    const group = await paidGroup(owner);
    expect(group).toMatchObject({ kind: "group", places: 5, used: 0, state: "active", totalCents: 5 * price, acceptBy: hongKongDay(180), canInvite: true, courses: [{ id: course }] });
    expect(await read(orderSchema, owner.browser, "GET /orders/[id]", undefined, { id: group.orderId, query: "?locale=en" })).toMatchObject({ purpose: "group", places: 5, totalCents: 5 * price });
    const emails = Array.from({ length: 20 }, () => newEmail());
    // Each window asks for one after another, and reads the group again when it changed.
    const window = async (mine: string[]) => {
      for (const email of mine) {
        for (let tries = 0; tries < 30; tries += 1) {
          const response = await invite(owner, await groupNow(owner, group.id), [email]);
          if (response.status !== 409) break;
        }
      }
    };
    await Promise.all([window(emails.slice(0, 10)), window(emails.slice(10))]);
    expect(await groupNow(owner, group.id)).toMatchObject({ used: 5 });
    const held = await members(owner, group.id);
    expect(held).toHaveLength(5);
    expect(await refusal(invite(owner, await groupNow(owner, group.id), [newEmail()]))).toBe("VALIDATION_FAILED, emails OUT_OF_RANGE");
    // One that ends frees its place at the next look.
    await lateNow("course_invitations", held[0]!.id);
    expect(await groupNow(owner, group.id)).toMatchObject({ used: 4 });
    expect((await members(owner, group.id)).find(({ id }) => id === held[0]!.id)).toMatchObject({ state: "expired", canRemove: false });
    expect((await invite(owner, await groupNow(owner, group.id), [newEmail()])).status).toBe(200);
    expect(await groupNow(owner, group.id)).toMatchObject({ used: 5 });
    expect(await access(owner)).toEqual([]);
  });

  it("gives none of its places to whoever pays for it, also after changing one's email", async () => {
    const owner = await person();
    const group = await paidGroup(owner, 2);
    const other = newEmail();
    expect(await refusal(invite(owner, group, [other, owner.email.toUpperCase()]))).toBe("VALIDATION_FAILED, emails INVALID_FORMAT");
    expect(await members(owner, group.id)).toEqual([]);
    const later = newEmail();
    expect((await invite(owner, group, [other, later])).status).toBe(200);
    await server.sql("update identity.users set email = $2 where id = $1", [owner.id, later]);
    const [own] = await waiting(owner);
    expect(await refusal(answer(owner, own!))).toBe("ACTION_FORBIDDEN");
    expect(await access(owner)).toEqual([]);
    expect((await answer(owner, own!, "decline")).status).toBe(200);
    expect(await groupNow(owner, group.id)).toMatchObject({ used: 1 });
  });

  it("invites all or none, leaves who is there, and takes back only what nobody accepted", async () => {
    const [owner, one, two, stranger] = [await person(), await person(), await person(), await person()];
    const group = await paidGroup(owner, 3);
    const key = randomUUID();
    const replies = await Promise.all([invite(owner, group, [one.email, two.email.toUpperCase()], key), invite(owner, group, [one.email, two.email.toUpperCase()], key)]);
    expect(replies.map(({ status }) => status)).toEqual([200, 200]);
    const now = courseGroupSchema.parse(await replies[0]!.json());
    expect(now).toMatchObject({ used: 2, version: group.version + 1 });
    expect(await refusal(invite(owner, group, [newEmail()]))).toBe("CONFLICT");
    expect(await refusal(invite(owner, now, [newEmail(), newEmail()]))).toBe("VALIDATION_FAILED, emails OUT_OF_RANGE");
    expect(courseGroupSchema.parse(await (await invite(owner, now, [one.email.toUpperCase(), two.email])).json())).toMatchObject({ used: 2, version: now.version });
    for (const address of ["GET /course-groups/[id]", "GET /course-groups/[id]/members"] as const) expect(await refusal(stranger.browser.send(address, undefined, { id: group.id }))).toBe("NOT_FOUND");
    expect(await refusal(invite(stranger, now, [newEmail()]))).toBe("NOT_FOUND");
    await sent(1, one.email, two.email);

    expect(await waiting(one)).toMatchObject([{ kind: "group", from: "Study friends", message: null, acceptBy: hongKongDay(30), accessDays: 100 }]);
    expect((await answer(one, (await waiting(one))[0]!)).status).toBe(200);
    expect(await access(one)).toMatchObject([{ source: "group", days: 100 }]);
    const remove = (member: { id: string; version: number }) => owner.browser.send("POST /course-groups/[id]/members/[memberId]/remove", { version: member.version }, { id: group.id, parts: { memberId: member.id } });
    const list = await members(owner, group.id);
    expect(Object.keys(list[0]!).sort()).toEqual(["canRemove", "email", "id", "invitedAt", "state", "version"]);
    const [taken, open] = [list.find(({ email }) => email === one.email)!, list.find(({ email }) => email === two.email.toUpperCase())!];
    expect(taken).toMatchObject({ state: "accepted", canRemove: false });
    expect(await refusal(remove(taken))).toBe("ACTION_FORBIDDEN");
    expect(groupMemberSchema.parse(await (await remove(open)).json())).toMatchObject({ state: "withdrawn", canRemove: false });
    expect(await refusal(answer(two, (await waiting(two))[0]!))).toBe("ACTION_FORBIDDEN");
    // A no and a second invitation use the same place.
    const again = courseGroupSchema.parse(await (await invite(owner, await groupNow(owner, group.id), [two.email])).json());
    expect(again).toMatchObject({ used: 2 });
    expect((await answer(two, (await waiting(two))[0]!, "decline")).status).toBe(200);
    expect(await groupNow(owner, group.id)).toMatchObject({ used: 1 });
    expect(await members(owner, group.id)).toHaveLength(2);
  });

  it("ends after its last day or a full refund, and accepted places stay", async () => {
    const [owner, one, two] = [await person(), await person(), await person()];
    const group = await paidGroup(owner, 2);
    await invite(owner, group, [one.email, two.email]);
    await answer(one, (await waiting(one))[0]!);
    await lateNow("course_groups", group.id);
    expect(await groupNow(owner, group.id)).toMatchObject({ state: "ended", canInvite: false });
    expect(await refusal(answer(two, (await waiting(two))[0]!))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(invite(owner, await groupNow(owner, group.id), [newEmail()]))).toBe("ACTION_FORBIDDEN");
    await server.sql("update app.course_groups set accept_by = app.today_in_hong_kong() + 5 where id = $1", [group.id]);
    await refund(group.orderId);
    expect(await groupNow(owner, group.id)).toMatchObject({ state: "ended", used: 1 });
    expect(await waiting(two)).toMatchObject([{ state: "withdrawn" }]);
    expect(await access(one)).toMatchObject([{ endedBy: null }]);
  });

  it("tells Finance what everybody with a place used together", async () => {
    const [owner, one, two, no] = [await person(), await person(), await person(), await person()];
    const started = await startCourse(tutor, "used-by-a-group", { price: { amountCents: price, currency: "HKD" }, accessDays: 100 });
    const video = await addVideo(tutor, started.id, "Video", mp4(600));
    const shown = await publishWith(tutor, admin, started, [{ kind: "video", id: video.id }]);
    const lesson = lessonsOf(shown)[0]!.id;
    const group = await paidGroup(owner, 4, shown.id);
    const lines = await server.sql<{ lineId: string }>('select id as "lineId" from app.order_lines where order_id = $1', [group.orderId]);
    const { id } = await read(managedRefundSchema, finance.browser, "POST /managed-refunds", { orderId: group.orderId, lines: [{ ...lines[0]!, amountCents: 100 }], note: "Asked", message: null });
    const see = () => read(refundUsageSchema, finance.browser, "GET /managed-refunds/[id]/usage", undefined, { id });
    const watch = async ({ browser }: Person, until: number) => {
      const place = { parts: { courseId: shown.id, lessonId: lesson } };
      const { playbackId } = await read(playbackSchema, browser, "POST /my-courses/[courseId]/lessons/[lessonId]/playback", { replaces: null }, place);
      await server.sql("update app.playbacks set started_at = started_at - interval '300 seconds', last_at = last_at - interval '300 seconds' where id = $1", [playbackId]);
      expect((await browser.send("PUT /playbacks/[id]/progress", { sequence: 1, positionSeconds: until, watched: [[0, until]] }, { id: playbackId })).status).toBe(200);
    };
    const joins = async (who: Person, given: "accept" | "decline" = "accept") => {
      expect((await answer(who, (await waiting(who))[0]!, given)).status).toBe(200);
      // They were there for a while before they watched.
      await server.sql("update app.course_invitations set answered_at = answered_at - interval '1 hour' where person_id = $1", [who.id]);
    };
    await invite(owner, group, [one.email, two.email, no.email]);
    // Nobody took a place yet: two wait, and one said no.
    await joins(no, "decline");
    expect(await see()).toMatchObject({ placesTaken: 0, deletedAccounts: 0, courses: [{ courseId: shown.id, watchedPercent: 0, lessonsOpened: 0, lastUsedAt: null }] });
    await joins(one);
    await watch(one, 60);
    expect(await see()).toMatchObject({ placesTaken: 1, courses: [{ watchedPercent: 10, lessonsOpened: 1 }] });
    // Both saw the first minute, and one saw three more: 300 of twice 600 seconds. The one lesson counts once for each.
    await joins(two);
    await watch(two, 240);
    const all = await see();
    expect(all).toMatchObject({ placesTaken: 2, courses: [{ watchedPercent: 25, lessonsOpened: 2 }] });
    expect(all.courses[0]!.lastUsedAt).not.toBeNull();
    for (const { browser } of [owner, one]) expect(await refusal(browser.send("GET /managed-refunds/[id]/usage", undefined, { id }))).toBe("FORBIDDEN");
    // Whoever deletes their account keeps the place taken, but nobody knows any more what they used.
    await server.sql("select app.erase_later_records($1, $2)", [two.id, two.email]);
    expect(await see()).toMatchObject({ placesTaken: 2, deletedAccounts: 1, courses: [{ watchedPercent: 5, lessonsOpened: 1 }] });
  });
});

describe("a licence for a school", () => {
  it("is made by Finance with proof, and waits for the money", async () => {
    const contact = await person();
    for (const { browser } of [support, contact]) {
      expect(await refusal(browser.send("GET /managed-groups"))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("POST /managed-groups", licenceBody(contact.email)))).toBe("FORBIDDEN");
    }
    expect(await refusal(addLicence(licenceBody(contact.email, { startsOn: "2020-01-01", endsOn: "2020-01-02" })))).toBe("VALIDATION_FAILED, endsOn INVALID_FORMAT");
    const batches = await publicCourse(server);
    await publicBatch(server, batches);
    expect(await refusal(addLicence(licenceBody(contact.email, { courses: [{ courseId: batches, cents: 1 }] })))).toBe("ACTION_FORBIDDEN");
    const key = randomUUID();
    const body = licenceBody(contact.email);
    const [made, again] = await Promise.all((await Promise.all([addLicence(body, finance, key), addLicence(body, finance, key)])).map(async (reply) => managedGroupSchema.parse(await reply.json())));
    expect(again!.group.id).toBe(made!.group.id);
    expect(made).toMatchObject({ contact: { name: null, email: contact.email }, agreement: "MADE-UP-1", actions: ["confirmPayment", "end"], group: { kind: "school", state: "awaitingPayment", totalCents: 90_000, places: 3, used: 0, canInvite: false } });
    expect(await refusal(invite(contact, made!.group, [newEmail()]))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(act(made!, confirmPayment(hongKongDay(1))))).toBe("VALIDATION_FAILED, paidOn INVALID_FORMAT");
    // Two clicks, one payment.
    const pay = confirmPayment();
    const statuses = await Promise.all([act(made!, pay), act(made!, pay, admin)]);
    expect(statuses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await server.sql("select amount_cents, reference from app.ledger_entries where licence_id = $1", [made!.group.id])).toEqual([{ amount_cents: 90_000, reference: pay.bankReference }]);
    await sent(1, contact.email);
    expect(await notices(contact)).toContainEqual({ kind: "courseWaiting", from: "school" });
    const found = (await read(managedGroupsResponseSchema, finance.browser, "GET /managed-groups", undefined, { query: "?kind=school&state=active&limit=100" })).items.find(({ group }) => group.id === made!.group.id)!;
    expect(found).toMatchObject({ contact: { name: "Tai Man Chan" }, actions: ["end"], group: { state: "active", canInvite: true } });
  });

  it("gives every course until its last day, and ends for everyone", async () => {
    const [contact, pupil, late] = [await person(), await person(), await person()];
    const second = await publicCourse(server);
    const licence = await paidLicence(contact.email, { courses: [{ courseId: course, cents: 0 }, { courseId: second, cents: 1 }], places: 2, startsOn: hongKongDay(3), endsOn: hongKongDay(12) });
    const group = await groupNow(contact, licence.group.id);
    expect((await invite(contact, group, [pupil.email, late.email])).status).toBe(200);
    // Never past the last day.
    expect(await waiting(pupil)).toMatchObject([{ kind: "school", from: "Made-up School", courses: [{ id: course }, { id: second }], accessDays: null, endsOn: hongKongDay(12), acceptBy: hongKongDay(12) }]);
    expect((await answer(pupil, (await waiting(pupil))[0]!)).status).toBe(200);
    expect((await access(pupil)).map(({ courseId, source, days }) => [courseId, source, days]).sort()).toEqual([[course, "group", 10], [second, "group", 10]].sort());
    const [now] = (await read(managedGroupsResponseSchema, finance.browser, "GET /managed-groups", undefined, { query: "?kind=school&limit=1" })).items;
    expect(managedGroupSchema.parse(await (await act(now!, { action: "end", reason: "Made up" }, admin)).json())).toMatchObject({ group: { state: "ended", used: 1 }, actions: [] });
    expect((await access(pupil)).map(({ endedBy }) => endedBy)).toEqual(["group", "group"]);
    expect(await refusal(answer(late, (await waiting(late))[0]!))).toBe("ACTION_FORBIDDEN");
  });

  it("costs what was entered, and every report agrees with the ledger", async () => {
    const [mine, free] = [await publicCourse(server), await publicCourse(server)];
    await together(server, async (client) => {
      await client.query("update app.courses set owner_id = $2 where id = $1", [mine, tutor.id]);
      await client.query("set local session_replication_role = replica");
      await client.query("delete from app.course_owners where course_id = $1", [mine]);
      await client.query("insert into app.course_owners (course_id, since, owner_id) values ($1, '2020-01-01', $2)", [mine, tutor.id]);
    });
    await finance.browser.send("POST /compensation-rules", { tutorId: tutor.id, courseId: null, shareBasisPoints: 5_000, feesTakenOffFirst: false, startsOn: "2021-01-01", reason: "Agreed" });
    const lastMonth = `${new Date(new Date(`${hongKongDay().slice(0, 7)}-01T00:00:00Z`).getTime() - 1).toISOString().slice(0, 7)}-10`;
    const report = (from: string, to: string) => read(financeReportSchema, finance.browser, "GET /finance-report", undefined, { query: `?from=${from}&to=${to}` });
    const before = await report(lastMonth, hongKongDay());
    const licence = await paidLicence(newEmail(), { courses: [{ courseId: mine, cents: 70_001 }, { courseId: free, cents: 0 }] }, lastMonth);
    // One entry for each course that cost something, on the day it was paid.
    const entries = await server.sql<{ cents: number; day: string }>("select amount_cents as cents, app.day_in_hong_kong(recorded_at)::text as day from app.ledger_entries where licence_id = $1", [licence.group.id]);
    expect(entries).toEqual([{ cents: 70_001, day: lastMonth }]);
    const after = await report(lastMonth, hongKongDay());
    expect(after.total.salesCents - before.total.salesCents).toBe(70_001);
    expect(after.total.netCents - before.total.netCents).toBe(70_001);
    expect([after.total.orders, after.unsettledCents, after.methods]).toEqual([before.total.orders, before.unsettledCents, before.methods]);
    expect(after.courses.find(({ courseId }) => courseId === mine)).toMatchObject({ salesCents: 70_001, orders: 0 });
    const [{ sum }] = (await server.sql<{ sum: string }>("select sum(amount_cents) as sum from app.ledger_entries where app.day_in_hong_kong(recorded_at) between $1 and $2", [lastMonth, hongKongDay()])) as [{ sum: string }];
    expect(after.total.salesCents - after.total.discountCents - after.total.refundedCents - after.total.disputedCents + after.total.otherCents).toBe(Number(sum));
    const file = await (await finance.browser.send("POST /exports", { kind: "ledger", from: lastMonth, to: lastMonth, courseId: mine, reason: "Made up" })).text();
    expect(file).toContain("70001");
    expect(file).toContain("BANK-");

    const earning = async (month: string) => (await read(earningsResponseSchema, finance.browser, "GET /earnings", undefined, { query: "?limit=100" })).items.find((item) => item.month === month)!;
    const working = await earning(lastMonth.slice(0, 7));
    expect(working).toMatchObject({ salesCents: 70_001, earnedCents: 35_001, feesKnown: true });
    expect((await finance.browser.send("POST /earnings/[id]/actions", { action: "approve", version: working.version, paidOn: null }, { id: working.id })).status).toBe(200);
    // That month is settled, so more money for it counts today.
    const more = await paidLicence(newEmail(), { courses: [{ courseId: mine, cents: 500 }] }, lastMonth);
    expect(await server.sql("select app.day_in_hong_kong(recorded_at)::text as day from app.ledger_entries where licence_id = $1", [more.group.id])).toEqual([{ day: hongKongDay() }]);
    // Nobody can write another amount, or the same one again.
    await expect(server.sql("insert into app.ledger_entries (kind, currency, amount_cents, reference, licence_id, licence_course_id) values ('payment', 'HKD', 500, 'x', $1, $2)", [more.group.id, mine])).rejects.toThrow(/unique/);
    await expect(server.sql("insert into app.ledger_entries (kind, currency, amount_cents, reference, licence_id, licence_course_id) values ('payment', 'HKD', 501, 'x', $1, $2)", [more.group.id, mine])).rejects.toThrow(/agreed/);
  });

  it("that costs nothing writes nothing, and one that is never paid is cancelled", async () => {
    const nothing = await paidLicence(newEmail(), { courses: [{ courseId: course, cents: 0 }] });
    expect(nothing.group).toMatchObject({ state: "active", totalCents: 0 });
    expect(await server.sql("select from app.ledger_entries where licence_id = $1", [nothing.group.id])).toHaveLength(0);
    const unpaid = managedGroupSchema.parse(await (await addLicence(licenceBody(newEmail()))).json());
    expect(managedGroupSchema.parse(await (await act(unpaid, { action: "end", reason: "Made up" })).json())).toMatchObject({ group: { state: "cancelled" }, actions: [] });
  });
});

describe("a deleted account", () => {
  it("leaves no address and no words, and the giver can have the money back", async () => {
    const [giver, friend] = [await person(), await person()];
    await paidGift(giver, friend.email);
    const group = await paidGroup(giver, 2);
    await invite(giver, group, [friend.email]);
    await server.sql("select app.erase_later_records($1, $2)", [friend.id, friend.email]);
    expect(await gifts(giver)).toMatchObject([{ state: "declined", canCancel: true, email: "deleted-account@example.invalid" }]);
    expect(await groupNow(giver, group.id)).toMatchObject({ used: 0 });
    await server.sql("select app.erase_later_records($1, $2)", [giver.id, giver.email]);
    const left = await server.sql("select from app.course_invitations known where known::text like any (array[$1, $2, '%Good luck%']) and order_id in (select id from app.orders where person_id = $3)", [`%${friend.email}%`, `%${giver.email}%`, giver.id]);
    expect(left).toHaveLength(0);
  });
});
