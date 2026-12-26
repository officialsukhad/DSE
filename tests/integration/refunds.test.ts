import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsResponseSchema, orderSchema, receiptSchema, refundReasons, type Order } from "../../src/contracts/commerce";
import {
  managedOrderSchema,
  managedOrdersResponseSchema,
  managedPaymentsResponseSchema,
  managedRefundSchema,
  managedRefundsResponseSchema,
  type ManagedRefund,
} from "../../src/contracts/commerce-staff";
import type { PaymentReport, RefundReport, RefundRequest } from "../../src/server/payments/company";
import { readSimulatedMessages } from "../support/simulated-messages";
import { messageAboutDispute, messageAboutRefund, signatureOf, type SimulatedMessage } from "../support/simulated-payments";
import { Browser, logLines, origin, registerFully, startServer, type TestServer } from "./browser";
import { addOrder, addPayment, paidOrder, publicBatch, publicCourse, receive, together, type Line } from "./order-records";
import { read, refusal } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

/** What the made-up company does, when a test wants something else than usual. */
const company = vi.hoisted(() => ({
  sent: [] as RefundRequest[],
  create: null as ((request: RefundRequest) => Promise<unknown>) | null,
  find: null as (() => Promise<unknown>) | null,
  list: null as { payments: PaymentReport[]; refunds: RefundReport[] } | null,
  payment: null as PaymentReport | null,
}));
vi.mock("../../src/server/payments/simulated", async (original) => {
  const { simulatedCompany } = await original<typeof import("../../src/server/payments/simulated")>();
  return {
    simulatedCompany: () => {
      const real = simulatedCompany();
      return {
        ...real,
        createRefund: (request: RefundRequest) => {
          company.sent.push(request);
          return company.create ? company.create(request) : real.createRefund(request);
        },
        findRefund: () => (company.find ? company.find() : Promise.resolve(null)),
        findPayment: () => Promise.resolve(company.payment),
        listRecords: () => Promise.resolve(company.list),
      };
    },
  };
});

const secret = "made-up-secret-for-tests-made-up-secret";
const buyer = "refund-buyer@example.invalid";
let server: TestServer;
let student: Browser;
let person: string;
let other: Browser;
let finance: Browser;
let second: Browser;
let admin: Browser;
let support: Browser;
/** Works in Finance and buys courses too. */
let both: Browser;
let bothPerson: string;

beforeAll(async () => {
  server = await startServer();
  [student, other] = [await registerFully(server, buyer), await registerFully(server, "refund-other@example.invalid")];
  person = await idOf(server, buyer);
  finance = (await staffMember(server, "refund-finance@example.invalid", "finance")).browser;
  second = (await staffMember(server, "refund-second@example.invalid", "finance")).browser;
  admin = (await staffMember(server, "refund-admin@example.invalid", "admin")).browser;
  support = (await staffMember(server, "refund-support@example.invalid", "support")).browser;
  const member = await staffMember(server, "refund-both@example.invalid", "finance");
  await server.sql("insert into app.workspace_access (person_id, workspace) values ($1, 'student')", [member.id]);
  [both, bothPerson] = [member.browser, member.id];
});
afterAll(() => server?.stop());
beforeEach(async () => {
  Object.assign(company, { sent: [], create: null, find: null, list: null, payment: null });
  await server.sql("delete from identity.attempts");
  await server.sql("delete from identity.sent_emails");
});

/** An order of HK$630 with 10% off, or of these lines. */
const buy = async (who = person, lines?: readonly Line[]) => paidOrder(server, who, lines ?? [{ course: await publicCourse(server), discount: 6_300 }]);
const query = "?locale=en";
const orderOf = (id: string, browser = student) => read(orderSchema, browser, "GET /orders/[id]", undefined, { id, query });
const askFor = (id: string, lineIds: string[], options: { key?: string; browser?: Browser; details?: string | null } = {}) =>
  (options.browser ?? student).send("POST /orders/[id]/refunds", { lineIds, reason: "timetable", details: options.details ?? null }, { id, query, key: options.key });
/** The student asks. Returns the identifier of the refund. */
async function ask(id: string, lineIds: string[], browser = student): Promise<string> {
  const response = await askFor(id, lineIds, { browser });
  expect(response.status).toBe(201);
  return orderSchema.parse(await response.json()).refunds.at(-1)!.id;
}
const withdraw = (id: string, refund: string, browser = student) => browser.send("POST /orders/[id]/refunds/[refundId]/withdraw", undefined, { id, parts: { refundId: refund }, query });
const refundOf = (id: string, browser = finance) => read(managedRefundSchema, browser, "GET /managed-refunds/[id]", undefined, { id });
const managed = (id: string, browser = finance) => read(managedOrderSchema, browser, "GET /managed-orders/[id]", undefined, { id });

const words = { note: "Checked with the student", message: "This is what we decided." };
type Decision = "approve" | "confirm" | "refuse" | "retry";
/** Sends a decision about the refund as it is now. An approval pays back all that is left, unless it says otherwise. */
async function act(browser: Browser, id: string, action: Decision, changes: { lines?: ManagedRefund["lines"][number][] | { lineId: string; amountCents: number }[]; version?: number; key?: string } = {}) {
  const now = await refundOf(id, admin);
  const { key, version = now.version, lines = now.lines.map(({ lineId, leftCents }) => ({ lineId, amountCents: leftCents })) } = changes;
  const body = { action, version, note: words.note, ...(action === "approve" && { lines }), ...((action === "approve" || action === "refuse") && { message: words.message }) };
  return browser.send("POST /managed-refunds/[id]/actions", body, { id, key });
}
async function done(browser: Browser, id: string, action: Decision, changes?: Parameters<typeof act>[3]): Promise<ManagedRefund> {
  const response = await act(browser, id, action, changes);
  expect(response.ok ? "" : await response.clone().text()).toBe("");
  return managedRefundSchema.parse(await response.json());
}

/** The company's server, not a browser. */
async function send(message: SimulatedMessage): Promise<number> {
  const body = JSON.stringify(message);
  const { POST } = await import("../../src/app/api/v1/payment-messages/route");
  return (await POST(new Request(`${origin}/api/v1/payment-messages`, { method: "POST", body, headers: signatureOf(body, secret) }))).status;
}
async function say(id: string, state: "succeeded" | "failed", changes: Parameters<typeof messageAboutRefund>[3] = {}): Promise<void> {
  const { amountCents } = await refundOf(id, admin);
  expect(await send(messageAboutRefund(id, amountCents!, state, changes))).toBe(200);
}
const dispute = (payment: string, state: "open" | "won" | "lost") => send(messageAboutDispute(payment, state, { paymentReference: `made-up-${payment}` }));
const results = async (refund: string) =>
  (await server.sql<{ result: string }>("select result from app.provider_events where refund_id = $1 order by id", [refund])).map(({ result }) => result);

const run = async () => (await import("../../src/server/jobs/run")).runJobs();
/** What exists because of this order. */
async function made(order: string) {
  await run();
  const [row] = await server.sql<{ back: number; entries: number; notes: number; notices: string[] | null; withdrawn: number }>(
    `select (select coalesce(-sum(amount_cents), 0)::int from app.ledger_entries where order_id = $1 and kind = 'refund') as back,
      (select count(*)::int from app.ledger_entries where order_id = $1 and kind = 'refund') as entries,
      (select count(*)::int from app.receipts where order_id = $1 and kind = 'creditNote') as notes,
      (select jsonb_agg(kind order by created_at, kind) from app.notifications where order_id = $1 and kind like 'refund%') as notices,
      (select count(*)::int from app.course_access access join app.order_lines lines on lines.id = line_id where order_id = $1 and withdrawn_at is not null) as withdrawn`,
    [order],
  );
  const emails = readSimulatedMessages(server.messages, buyer).filter((message) => "orderId" in message && message.orderId === order && message.kind.startsWith("refund"));
  return { ...row!, emails: emails.map(({ kind }) => kind) };
}
const nothing = { back: 0, entries: 0, notes: 0, notices: null, withdrawn: 0, emails: [] };
const audit = async (record: string) =>
  (await server.sql<{ action: string }>("select action from app.audit_events where record_id = $1 and reason is not null order by id", [record])).map(({ action }) => action);

describe("a refund that the student asks for", () => {
  it("goes back after one yes, and only then ends the access", async () => {
    const { id, lineIds } = await buy();
    expect((await orderOf(id)).lines[0]).toMatchObject({ canAskRefund: true, refundedCents: 0 });
    const refund = await ask(id, lineIds);
    expect(await orderOf(id)).toMatchObject({ lines: [{ canAskRefund: false }], refunds: [{ id: refund, state: "requested", lineIds, reason: "timetable", amountCents: null, message: null, endedAt: null }] });
    const [payment] = await server.sql<{ paidAt: Date }>('select paid_at as "paidAt" from app.payments where order_id = $1', [id]);
    expect(await refundOf(refund)).toMatchObject({
      payment: { amountCents: 56_700, paidAt: payment!.paidAt.toISOString() },
      state: "requested", version: 1, studentName: "Made Up", amountCents: null, isDisputed: false, secondApprovalAboveCents: 100_000,
      lines: [{ lineId: lineIds[0], paidCents: 56_700, leftCents: 56_700, amountCents: null }], history: [{ action: "request" }], actions: ["approve", "refuse"],
    });

    const approved = await done(finance, refund, "approve");
    expect(approved).toMatchObject({ state: "processing", amountCents: 56_700, message: words.message, actions: [] });
    expect(company.sent).toEqual([{ refundId: refund, try: 1, paymentReference: expect.stringMatching(/^made-up-/) as string, amountCents: 56_700, currency: "HKD" }]);
    // The company only said that it is working on it.
    expect(await made(id)).toEqual(nothing);
    expect(await orderOf(id)).toMatchObject({ refundedCents: 0, refunds: [{ state: "processing", amountCents: 56_700, message: words.message }] });

    await say(refund, "succeeded");
    expect(await made(id)).toEqual({ back: 56_700, entries: 1, notes: 1, notices: ["refundPaid"], withdrawn: 1, emails: ["refundPaid"] });
    const order = await orderOf(id);
    expect(order).toMatchObject({ state: "paid", refundedCents: 56_700, lines: [{ refundedCents: 56_700, canAskRefund: false }], refunds: [{ state: "refunded" }], receipts: [{ kind: "receipt" }, { kind: "creditNote" }] });
    expect((await refundOf(refund)).history.map(({ action, byName, note }) => [action, byName !== null, note])).toEqual([["request", true, null], ["approve", true, words.note], ["succeed", false, null]]);
    expect(await audit(refund)).toEqual(["commerce.refundApprove"]);

    const [receipt, creditNote] = await Promise.all(order.receipts.map(({ id }) => read(receiptSchema, student, "GET /receipts/[id]", undefined, { id })));
    expect(receipt).toMatchObject({ totalCents: 56_700, discountCents: 6_300, receiptNumber: null });
    expect(creditNote).toMatchObject({ number: expect.stringMatching(/^CN-/) as string, receiptNumber: receipt!.number, subtotalCents: 56_700, discountCents: 0, totalCents: 56_700, reference: `simulated-${refund}-1` });
    expect(await refusal(other.send("GET /receipts/[id]", undefined, { id: creditNote!.id }))).toBe("NOT_FOUND");
    const { items } = await read(notificationsResponseSchema, student, "GET /notifications", undefined, { query });
    expect(items.filter(({ notice }) => "orderId" in notice && notice.orderId === id && notice.kind.startsWith("refund"))).toHaveLength(1);
  });

  it("keeps the access after a part, and ends it when the rest goes back", async () => {
    const { id, lineIds } = await buy();
    const [line] = lineIds as [string];
    const first = await ask(id, lineIds);
    await done(finance, first, "approve", { lines: [{ lineId: line, amountCents: 20_000 }] });
    await say(first, "succeeded");
    expect(await made(id)).toMatchObject({ back: 20_000, notes: 1, withdrawn: 0 });
    expect(await orderOf(id)).toMatchObject({ refundedCents: 20_000, lines: [{ canAskRefund: true }] });

    const rest = await ask(id, lineIds);
    for (const amountCents of [36_701, 56_700]) {
      expect(await refusal(act(finance, rest, "approve", { lines: [{ lineId: line, amountCents }] }))).toEqual(expect.stringContaining("VALIDATION_FAILED"));
    }
    expect(await refusal(act(finance, rest, "approve", { lines: [{ lineId: randomUUID(), amountCents: 1 }] }))).toEqual(expect.stringContaining("VALIDATION_FAILED"));
    expect(await refundOf(rest)).toMatchObject({ state: "requested", version: 1, lines: [{ leftCents: 36_700, amountCents: null }] });
    await done(finance, rest, "approve");
    await say(rest, "succeeded");
    expect(await made(id)).toMatchObject({ back: 56_700, entries: 2, notes: 2, withdrawn: 1 });
  });

  it("changes nothing when it is refused, and can be asked for again", async () => {
    const { id, lineIds } = await buy();
    const refund = await ask(id, lineIds);
    expect(await done(finance, refund, "refuse")).toMatchObject({ state: "refused", actions: [] });
    expect(await made(id)).toEqual({ ...nothing, notices: ["refundRefused"], emails: ["refundRefused"] });
    expect(await orderOf(id)).toMatchObject({ refundedCents: 0, lines: [{ canAskRefund: true }], refunds: [{ state: "refused", amountCents: null, message: words.message }] });
    expect(company.sent).toEqual([]);
    await ask(id, lineIds);
  });

  it("can have each reason that the page offers", async () => {
    const [rule] = await server.sql<{ definition: string }>(
      "select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'app.refunds'::regclass and conname = 'refunds_reason_check'",
    );
    expect(rule!.definition.match(/'(\w+)'/g)?.map((reason) => reason.slice(1, -1))).toEqual([...refundReasons]);
  });

  it("leaves the access of another purchase of the same course", async () => {
    const [course, bundle] = [await publicCourse(server), await publicCourse(server)];
    const alone = await buy(person, [{ course }]);
    const together_ = await buy(person, [{ course: bundle, gives: [course, await publicCourse(server)] }]);
    const refund = await ask(together_.id, together_.lineIds);
    await done(finance, refund, "approve");
    await say(refund, "succeeded");
    expect(await made(together_.id)).toMatchObject({ withdrawn: 2 });
    expect(await made(alone.id)).toMatchObject({ withdrawn: 0 });
    expect((await managed(alone.id)).access).toMatchObject([{ courseId: course, state: "active" }]);
    expect((await managed(together_.id)).access).toMatchObject([{ state: "withdrawn" }, { state: "withdrawn" }]);
  });

  it("frees the place in a batch that has not started", async () => {
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 1 });
    const { id, lineIds } = await buy(person, [{ course, startsAt: new Date(Date.now() + 86_400_000) }]);
    await together(server, async (client) => {
      await client.query("set local session_replication_role = replica");
      await client.query("update app.order_courses set batch_id = $1 where line_id = $2", [batch, lineIds[0]]);
    });
    const left = async () => (await server.sql("select app.places_left($1) as left", [batch]))[0];
    expect(await left()).toEqual({ left: 0 });
    const refund = await ask(id, lineIds);
    await done(finance, refund, "approve");
    expect(await left()).toEqual({ left: 0 });
    await say(refund, "succeeded");
    expect(await left()).toEqual({ left: 1 });
  });

  it("is asked for once at a time, once for each key, and only in one's own paid order", async () => {
    const { id, lineIds } = await buy(person, [{ course: await publicCourse(server), price: 40_000 }, { course: await publicCourse(server), price: 40_000 }]);
    const [first, second_] = lineIds as [string, string];
    const key = randomUUID();
    const replies = await Promise.all([askFor(id, [first], { key }), askFor(id, [first], { key })]);
    expect(replies.map(({ status }) => status)).toEqual([201, 201]);
    expect(await refusal(askFor(id, [first]))).toBe("CONFLICT");
    expect((await orderOf(id)).refunds).toHaveLength(1);
    expect(await refusal(askFor(id, [second_], { key }))).toBe("CONFLICT");
    expect(await refusal(askFor(id, lineIds))).toBe("CONFLICT");
    expect(await refusal(askFor(id, [second_, randomUUID()]))).toEqual(expect.stringContaining("VALIDATION_FAILED"));
    expect(await refusal(askFor(id, [second_], { browser: other }))).toBe("NOT_FOUND");
    expect(await refusal(askFor(id, [second_], { browser: finance }))).toBe("ACTION_FORBIDDEN");
    await ask(id, [second_]);

    const unpaid = await together(server, async (client) => {
      const order = await addOrder(client, person, [{ course: await publicCourse(server) }]);
      await addPayment(client, order.id);
      return order;
    });
    expect(await refusal(askFor(unpaid.id, unpaid.lineIds))).toBe("ACTION_FORBIDDEN");
    expect(await (await student.send("POST /orders/[id]/cancel", undefined, { id: unpaid.id, query })).json()).toMatchObject({ state: "cancelled" });
    // The access of this one is over.
    const old = await buy();
    await together(server, async (client) => {
      await client.query("set local session_replication_role = replica");
      await client.query("update app.course_access set starts_at = now() - interval '2 days', ends_at = now() - interval '1 day' where line_id = $1", [old.lineIds[0]]);
    });
    expect(await refusal(askFor(old.id, old.lineIds))).toBe("ACTION_FORBIDDEN");
  });

  it("can be withdrawn until it is approved for good, also twice", async () => {
    const { id, lineIds } = await buy();
    const refund = await ask(id, lineIds);
    expect(await refusal(withdraw(id, refund, other))).toBe("NOT_FOUND");
    expect(await refusal(withdraw((await buy()).id, refund))).toBe("NOT_FOUND");
    for (let time = 0; time < 2; time += 1) {
      const order: Order = orderSchema.parse(await (await withdraw(id, refund)).json());
      expect(order).toMatchObject({ refunds: [{ state: "withdrawn" }], lines: [{ canAskRefund: true }] });
    }
    expect((await refundOf(refund)).history.map(({ action }) => action)).toEqual(["request", "withdraw"]);
    expect(await refusal(act(finance, refund, "approve"))).toBe("CONFLICT");
    const again = await ask(id, lineIds);
    await done(finance, again, "approve");
    expect(await refusal(withdraw(id, again))).toBe("CONFLICT");
  });
});

describe("the second yes", () => {
  const dear = async () => buy(person, [{ course: await publicCourse(server), price: 90_000 }, { course: await publicCourse(server), price: 90_000 }]);

  it("is needed above HK$1,000 for the whole order, however it is split", async () => {
    const { id, lineIds } = await dear();
    const [one, two] = [await ask(id, [lineIds[0]!]), await ask(id, [lineIds[1]!])];
    expect(await done(finance, one, "approve")).toMatchObject({ state: "processing" });
    expect(await done(finance, two, "approve")).toMatchObject({ state: "awaitingSecond", actions: ["refuse"] });
    expect(company.sent).toHaveLength(1);
    // The student learns nothing of it.
    expect((await orderOf(id)).refunds.at(-1)).toMatchObject({ state: "requested", amountCents: null, message: null });
    expect(await refusal(act(finance, two, "confirm"))).toBe("ACTION_FORBIDDEN");
    expect((await refundOf(two, second)).actions).toEqual(["confirm", "refuse"]);
    expect(await done(second, two, "confirm")).toMatchObject({ state: "processing" });
    expect(company.sent.map(({ refundId }) => refundId)).toEqual([one, two]);
    expect(await audit(two)).toEqual(["commerce.refundApprove", "commerce.refundConfirm"]);
  });

  it("is needed when two approvals come at once", async () => {
    const { id, lineIds } = await dear();
    const [one, two] = [await ask(id, [lineIds[0]!]), await ask(id, [lineIds[1]!])];
    const states = (await Promise.all([done(finance, one, "approve"), done(second, two, "approve")])).map(({ state }) => state);
    expect(states.sort()).toEqual(["awaitingSecond", "processing"]);
  });

  it("is exactly not needed at HK$1,000", async () => {
    const { id, lineIds } = await dear();
    const refund = await ask(id, lineIds);
    const lines = (cents: number) => [{ lineId: lineIds[0]!, amountCents: 50_000 }, { lineId: lineIds[1]!, amountCents: cents }];
    expect(await done(finance, refund, "approve", { lines: lines(50_000) })).toMatchObject({ state: "processing", amountCents: 100_000 });
    const next = await dear();
    const above = await ask(next.id, next.lineIds);
    expect(await done(finance, above, "approve", { lines: lines(50_001).map((line, index) => ({ ...line, lineId: next.lineIds[index]! })) })).toMatchObject({ state: "awaitingSecond" });
    // The student can still change their mind.
    expect((await withdraw(next.id, above)).status).toBe(200);
    expect(await refusal(act(second, above, "confirm"))).toBe("CONFLICT");
    expect(await orderOf(next.id)).toMatchObject({ refunds: [{ state: "withdrawn", amountCents: null, message: null }] });
  });

  it("is always needed when staff start it, and the student hears nothing before", async () => {
    const { id, lineIds } = await buy();
    const start = (browser: Browser, changes: object = {}, key?: string) =>
      browser.send("POST /managed-refunds", { orderId: id, lines: [{ lineId: lineIds[0], amountCents: 100 }], ...words, ...changes }, { key });
    expect(await refusal(start(support))).toBe("FORBIDDEN");
    expect(await refusal(start(finance, { orderId: randomUUID() }))).toBe("NOT_FOUND");
    expect(await refusal(start(finance, { lines: [{ lineId: lineIds[0], amountCents: 56_701 }] }))).toEqual(expect.stringContaining("VALIDATION_FAILED"));
    expect(await refusal(start(finance, { lines: [{ lineId: randomUUID(), amountCents: 100 }] }))).toEqual(expect.stringContaining("VALIDATION_FAILED"));
    const key = randomUUID();
    const replies = await Promise.all([start(finance, {}, key), start(finance, {}, key)]);
    expect(replies.map(({ status }) => status)).toEqual([201, 201]);
    const [refund, repeat] = await Promise.all(replies.map(async (reply) => managedRefundSchema.parse(await reply.json())));
    expect(repeat!.id).toBe(refund!.id);
    expect(refund).toMatchObject({ state: "awaitingSecond", reason: null, details: null, amountCents: 100, actions: ["refuse"], history: [{ action: "start", note: words.note }] });
    expect(await orderOf(id)).toMatchObject({ refunds: [], lines: [{ canAskRefund: true }] });
    expect(await refusal(withdraw(id, refund!.id))).toBe("NOT_FOUND");
    expect(await refusal(act(finance, refund!.id, "confirm"))).toBe("ACTION_FORBIDDEN");
    expect(company.sent).toEqual([]);

    await done(admin, refund!.id, "confirm");
    expect(await orderOf(id)).toMatchObject({ refunds: [{ state: "processing", reason: null, amountCents: 100 }] });
    expect(await refusal(withdraw(id, refund!.id))).toBe("CONFLICT");
    await say(refund!.id, "succeeded");
    expect(await made(id)).toMatchObject({ back: 100, notes: 1, withdrawn: 0 });

    // One that a second person refuses was never seen, so nobody is told.
    const next = managedRefundSchema.parse(await (await start(finance)).json());
    await done(second, next.id, "refuse");
    expect((await orderOf(id)).refunds).toHaveLength(1);
    expect(await made(id)).toMatchObject({ notices: ["refundPaid"], emails: ["refundPaid"] });
  });

  it("never comes from the student, whatever else they do here", async () => {
    const own = await buy(bothPerson);
    const refund = await ask(own.id, own.lineIds, both);
    expect((await refundOf(refund, both)).actions).toEqual([]);
    expect(await managed(own.id, both)).toMatchObject({ actions: [], refunds: [{ id: refund }] });
    for (const action of ["approve", "refuse"] as const) expect(await refusal(act(both, refund, action))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(both.send("POST /managed-refunds", { orderId: own.id, lines: [{ lineId: own.lineIds[0], amountCents: 100 }], ...words }))).toBe("ACTION_FORBIDDEN");
    await done(finance, refund, "approve");
    // What a colleague wrote about it is not for them either.
    expect((await refundOf(refund, both)).history).toMatchObject([{ action: "request", note: null }, { action: "approve", note: null }]);
    expect((await refundOf(refund)).history.at(-1)).toMatchObject({ action: "approve", note: words.note });
  });
});

describe("two people at once", () => {
  it("never pay back more than what is left", async () => {
    const { id, lineIds } = await buy();
    const start = async (browser: Browser, amountCents: number) => browser.send("POST /managed-refunds", { orderId: id, lines: [{ lineId: lineIds[0], amountCents }], ...words });
    const replies = await Promise.all([start(finance, 40_000), start(second, 40_000), start(admin, 40_000), start(finance, 40_000)]);
    expect(replies.filter(({ ok }) => ok)).toHaveLength(1);
    for (const reply of replies.filter(({ ok }) => !ok)) expect(await refusal(reply)).toBe("VALIDATION_FAILED, lines.0.amountCents OUT_OF_RANGE");
    const { refunds } = await managed(id);
    expect(refunds).toMatchObject([{ amountCents: 40_000, state: "awaitingSecond" }]);
  });

  it("give one decision, and the second one is told that it changed", async () => {
    const { id, lineIds } = await buy();
    const refund = await ask(id, lineIds);
    const answers = await Promise.all([act(finance, refund, "approve", { version: 1 }), act(second, refund, "refuse", { version: 1 }), act(admin, refund, "approve", { version: 1 })]);
    expect(answers.filter(({ ok }) => ok)).toHaveLength(1);
    expect(answers.filter(({ status }) => status === 409)).toHaveLength(2);
    expect(company.sent.length).toBeLessThanOrEqual(1);
  });

  it("send the same decision twice and it counts once", async () => {
    const { id, lineIds } = await buy();
    const refund = await ask(id, lineIds);
    const key = randomUUID();
    const answers = await Promise.all([act(finance, refund, "approve", { version: 1, key }), act(finance, refund, "approve", { version: 1, key })]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(company.sent).toHaveLength(1);
    expect((await refundOf(refund)).history).toHaveLength(2);
  });
});

describe("the payment company", () => {
  const approved = async () => {
    const { id, lineIds, payment } = await buy();
    const refund = await ask(id, lineIds);
    await done(finance, refund, "approve");
    return { id, lineIds, refund, payment };
  };

  it("may repeat itself, and it counts once", async () => {
    const { id, refund } = await approved();
    const message = messageAboutRefund(refund, 56_700, "succeeded");
    expect(await Promise.all([send(message), send(message), send(messageAboutRefund(refund, 56_700, "succeeded"))])).toEqual([200, 200, 200]);
    await say(refund, "succeeded");
    expect(await send(messageAboutRefund(refund, 56_700, "processing"))).toBe(200);
    expect(await made(id)).toMatchObject({ back: 56_700, entries: 1, notes: 1, notices: ["refundPaid"], emails: ["refundPaid"] });
    // It cannot take it back either.
    await say(refund, "failed");
    expect((await refundOf(refund)).state).toBe("refunded");
    expect(await results(refund)).toEqual(["applied", "late", "late", "late", "contradicts"]);
    expect(logLines.some((line) => line.includes("refund.contradicts"))).toBe(true);
  });

  it("is not believed about another amount, currency, try or refund", async () => {
    const { id, refund } = await approved();
    await say(refund, "succeeded", { amountCents: 56_699 });
    await say(refund, "succeeded", { currency: "USD" });
    await say(refund, "succeeded", { try: 2 });
    await say(refund, "succeeded", { reference: "someone-else" });
    expect(await send(messageAboutRefund(randomUUID(), 56_700, "succeeded"))).toBe(200);
    expect(await made(id)).toEqual(nothing);
    expect((await refundOf(refund)).state).toBe("processing");
    expect(await results(refund)).toEqual(["contradicts", "contradicts"]);
  });

  it("does not answer, and is asked again instead of paying twice", async () => {
    company.create = () => Promise.reject(new Error("No answer about a made-up person"));
    const { id, refund } = await approved();
    expect(company.sent).toHaveLength(1);
    expect((await refundOf(refund)).state).toBe("processing");
    // A page that is open does not ask each time.
    await orderOf(id);
    await managed(id);
    expect(company.sent).toHaveLength(1);
    const aMinuteLater = () => server.sql("update app.refund_tries set checked_at = checked_at - interval '2 minutes' where refund_id = $1", [refund]);

    // It never arrived, so the same one is sent again, under the same name.
    await aMinuteLater();
    company.create = null;
    await orderOf(id);
    expect(company.sent.map(({ refundId, try: number }) => [refundId, number])).toEqual([[refund, 1], [refund, 1]]);
    // Now it is known, and the end is found by asking.
    await aMinuteLater();
    company.find = () => Promise.resolve({ refundId: refund, try: 1, reference: `simulated-${refund}-1`, state: "succeeded", currency: "HKD", amountCents: 56_700 });
    expect((await refundOf(refund)).state).toBe("refunded");
    expect(company.sent).toHaveLength(2);
    expect(await made(id)).toMatchObject({ back: 56_700, entries: 1 });
    expect(logLines.join("\n")).not.toContain("made-up person");
  });

  it("fails, which only staff see, and it is sent again as a new try", async () => {
    const { id, refund, lineIds } = await approved();
    await say(refund, "failed");
    expect(await refundOf(refund)).toMatchObject({ state: "failed", actions: ["retry", "refuse"] });
    expect((await orderOf(id)).refunds).toMatchObject([{ state: "processing", amountCents: 56_700 }]);
    expect(await made(id)).toEqual(nothing);
    expect(await done(second, refund, "retry")).toMatchObject({ state: "processing" });
    expect(company.sent.map(({ try: number }) => number)).toEqual([1, 2]);
    // The first try cannot count now, or both could.
    await say(refund, "succeeded");
    expect((await refundOf(refund)).state).toBe("processing");
    await say(refund, "succeeded", { try: 2, reference: `simulated-${refund}-2` });
    expect(await made(id)).toMatchObject({ back: 56_700, entries: 1 });
    expect((await orderOf(id)).lines).toMatchObject([{ id: lineIds[0], canAskRefund: false }]);
  });

  it("fails, and the freed amount can go another way, but not twice", async () => {
    const { id, refund, lineIds } = await approved();
    await say(refund, "failed");
    const start = await finance.send("POST /managed-refunds", { orderId: id, lines: [{ lineId: lineIds[0], amountCents: 10_000 }], ...words });
    expect(start.status).toBe(201);
    expect(await refusal(act(finance, refund, "retry"))).toBe("CONFLICT");
    // Even if the company finds out later that it did pay.
    await say(refund, "succeeded");
    expect(await results(refund)).toEqual(["applied", "contradicts"]);
    await done(finance, refund, "refuse");
    expect(await orderOf(id)).toMatchObject({ refunds: [{ state: "refused", message: words.message }] });
    expect(await made(id)).toMatchObject({ back: 0, notices: ["refundRefused"] });
  });

  it("finds out later that it did pay", async () => {
    const { id, refund } = await approved();
    await say(refund, "failed");
    await say(refund, "succeeded");
    expect((await refundOf(refund)).state).toBe("refunded");
    expect(await made(id)).toMatchObject({ back: 56_700, entries: 1 });
  });

  it("reports a dispute, which stops refunds and changes no access", async () => {
    const { id, lineIds, payment } = await buy();
    const refund = await ask(id, lineIds);
    expect(await send(messageAboutDispute(payment, "open"))).toBe(200);
    expect((await managed(id)).isDisputed).toBe(false);
    expect(await dispute(payment, "open")).toBe(200);
    expect(await dispute(payment, "open")).toBe(200);
    expect(await managed(id)).toMatchObject({ isDisputed: true, state: "paid", access: [{ state: "active" }], actions: [] });
    expect(logLines.filter((line) => line.includes("payment.disputed"))).toHaveLength(1);
    expect(await refundOf(refund)).toMatchObject({ isDisputed: true, actions: ["refuse"] });
    expect(await refusal(act(finance, refund, "approve"))).toBe("CONFLICT");
    expect(await refusal(finance.send("POST /managed-refunds", { orderId: id, lines: [{ lineId: lineIds[0], amountCents: 100 }], ...words }))).toBe("CONFLICT");
    const found = async (value: string) => (await read(managedOrdersResponseSchema, finance, "GET /managed-orders", undefined, { query: `?disputed=${value}&limit=100` })).items.some((order) => order.id === id);
    expect([await found("true"), await found("false")]).toEqual([true, false]);

    await dispute(payment, "won");
    // The first message, late.
    await dispute(payment, "open");
    expect(await managed(id)).toMatchObject({ isDisputed: false });
    await done(finance, refund, "approve");
  });

  it("wins a dispute for the payer, who then has the money already", async () => {
    const { id, lineIds, payment } = await buy();
    const refund = await ask(id, lineIds);
    await done(finance, refund, "approve");
    await say(refund, "failed");
    await dispute(payment, "lost");
    expect(await refundOf(refund)).toMatchObject({ isDisputed: true, actions: ["refuse"] });
    expect(await refusal(act(finance, refund, "retry"))).toBe("CONFLICT");
    await dispute(payment, "won");
    expect((await managed(id)).isDisputed).toBe(true);
  });
});

describe("a payment that bought nothing", () => {
  /** Money arrived, and something was in the way. */
  const reviewed = async (reason: string, cents?: number) =>
    together(server, async (client) => {
      const order = await addOrder(client, person, [{ course: await publicCourse(server) }]);
      const payment = await addPayment(client, order.id);
      await receive(client, payment, cents);
      await client.query("select app.review_payment($1, $2)", [payment, reason]);
      return { ...order, payment };
    });
  const resolve = async (browser: Browser, id: string, paymentId: string, decision: string, changes: object = {}) =>
    browser.send("POST /managed-orders/[id]/resolve", { paymentId, decision, version: (await managed(id, admin)).version, note: words.note, ...changes }, { id });

  it("gives the course after all, if it fits now", async () => {
    const { id, payment } = await reviewed("placeGone");
    expect(await managed(id)).toMatchObject({ state: "underReview", needsReview: true, reviews: [{ paymentId: payment, reason: "placeGone", actions: ["giveAccess", "payBack"] }] });
    expect(await refusal(resolve(finance, id, payment, "giveAccess", { version: 9 }))).toBe("CONFLICT");
    expect(await refusal(resolve(finance, id, randomUUID(), "giveAccess"))).toBe("CONFLICT");
    expect(await refusal(resolve(support, id, payment, "giveAccess"))).toBe("FORBIDDEN");
    const order = managedOrderSchema.parse(await (await resolve(finance, id, payment, "giveAccess")).json());
    expect(order).toMatchObject({ state: "paid", needsReview: false, reviews: [], access: [{ state: "active" }], receipts: [{ kind: "receipt" }] });
    expect(await audit(id)).toEqual(["commerce.giveAccess"]);
    expect(await refusal(resolve(finance, id, payment, "payBack"))).toBe("CONFLICT");
  });

  it("does not give it when it still does not fit", async () => {
    const { id, payment } = await reviewed("alreadyOwned");
    const [course] = await server.sql<{ id: string }>("select course_id as id from app.order_lines where order_id = $1", [id]);
    await buy(person, [{ course: course!.id }]);
    expect(await refusal(resolve(finance, id, payment, "giveAccess"))).toBe("CONFLICT");
    expect((await managed(id)).state).toBe("underReview");
  });

  it("goes back whole, with two people, and cancels the order", async () => {
    const { id, payment } = await reviewed("wrongAmount", 50_000);
    expect((await managed(id)).reviews).toMatchObject([{ actions: ["payBack"] }]);
    expect(await refusal(resolve(finance, id, payment, "giveAccess"))).toBe("CONFLICT");
    const pending = managedOrderSchema.parse(await (await resolve(finance, id, payment, "payBack")).json());
    expect(pending).toMatchObject({ state: "underReview", refunds: [{ state: "awaitingSecond", amountCents: 50_000 }], reviews: [{ actions: [] }] });
    expect(await refusal(resolve(second, id, payment, "payBack"))).toBe("CONFLICT");
    const first = pending.refunds[0]!.id;
    // The second person says no, so it is as before.
    await done(second, first, "refuse");
    expect((await managed(id)).reviews).toMatchObject([{ actions: ["payBack"] }]);
    const again = managedOrderSchema.parse(await (await resolve(finance, id, payment, "payBack")).json()).refunds.at(-1)!.id;
    expect(await done(second, again, "confirm")).toMatchObject({ state: "processing", lines: [], amountCents: 50_000 });
    await say(again, "succeeded");
    expect(await managed(id)).toMatchObject({ state: "cancelled", needsReview: false, refundedCents: 0, reviews: [], receipts: [], ledger: [{ amountCents: 50_000 }, { amountCents: -50_000 }] });
    expect(await orderOf(id)).toMatchObject({ state: "cancelled", refundedCents: 0, refunds: [{ id: again, state: "refunded", lineIds: [], reason: null, amountCents: 50_000 }] });
    expect(await made(id)).toMatchObject({ notes: 0, notices: ["refundPaid"], emails: ["refundPaid"] });
  });

  it("leaves a paid order as it is when it was paid twice", async () => {
    const { id } = await buy();
    const extra = await together(server, async (client) => {
      const payment = await addPayment(client, id);
      await receive(client, payment, 56_700);
      await client.query("select app.review_payment($1, 'paidTwice')", [payment]);
      return payment;
    });
    const refund = managedOrderSchema.parse(await (await resolve(finance, id, extra, "payBack")).json()).refunds[0]!.id;
    await done(second, refund, "confirm");
    await say(refund, "succeeded");
    expect(await managed(id)).toMatchObject({ state: "paid", refundedCents: 0, needsReview: false, access: [{ state: "active" }], receipts: [{ kind: "receipt" }] });
    expect((await orderOf(id)).lines).toMatchObject([{ canAskRefund: true, refundedCents: 0 }]);
  });
});

describe("the email about a decision", () => {
  it("goes without anything else happening", async () => {
    const { id, lineIds } = await buy();
    await done(finance, await ask(id, lineIds), "refuse");
    const about = () => readSimulatedMessages(server.messages, buyer).filter((message) => "orderId" in message && message.orderId === id && message.kind === "refundRefused");
    await vi.waitFor(() => expect(about()).toHaveLength(1));
  });
});

describe("who sees and decides", () => {
  it("is Finance and Super admins, with a recent proof", async () => {
    const { id, lineIds } = await buy();
    const refund = await ask(id, lineIds);
    for (const browser of [support, student]) {
      for (const [address, options] of [
        ["GET /managed-orders", {}], ["GET /managed-orders/[id]", { id }], ["GET /managed-payments", {}], ["GET /managed-refunds", {}], ["GET /managed-refunds/[id]", { id: refund }],
      ] as const) {
        expect(await refusal(browser.send(address, undefined, options))).toBe("FORBIDDEN");
      }
      expect(await refusal(act(browser, refund, "approve"))).toBe("FORBIDDEN");
    }
    expect(await refusal(finance.send("GET /managed-refunds/[id]", undefined, { id: randomUUID() }))).toBe("NOT_FOUND");
    expect(await refusal(finance.send("GET /managed-orders/[id]", undefined, { id: randomUUID() }))).toBe("NOT_FOUND");

    const email = "refund-late@example.invalid";
    const late = await staffMember(server, email, "finance");
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '11 minutes' where user_id = $1", [late.id]);
    expect(await refusal(act(late.browser, refund, "approve"))).toBe("PASSWORD_REQUIRED");
    expect((await refundOf(refund)).version).toBe(1);
    expect(await refusal(late.browser.send("POST /managed-refunds", { orderId: id, lines: [{ lineId: lineIds[0], amountCents: 100 }], ...words }))).toBe("PASSWORD_REQUIRED");
  });

  it("finds an order by number, receipt, reference, name or email, and not by the middle of a word", async () => {
    const [course] = [await publicCourse(server)];
    const { id, payment } = await buy(person, [{ course }]);
    const order = await managed(id);
    await together(server, async (client) => {
      await client.query("set local session_replication_role = replica");
      await client.query("update app.orders set first_name = '大文', last_name = '陳', name_order = 'lastNameFirst', email = 'zoe.quill@example.invalid' where id = $1", [id]);
    });
    const search = async (q: string) =>
      (await read(managedOrdersResponseSchema, finance, "GET /managed-orders", undefined, { query: `?limit=100&q=${encodeURIComponent(q)}` })).items.some((item) => item.id === id);
    for (const q of [order.number, order.number.toLowerCase(), order.receipts[0]!.number, `made-up-${payment}`, "ZOE", "quil", "zoe.quill@example.invalid", "陳大文", "大文", "陳大"]) {
      expect([q, await search(q)]).toEqual([q, true]);
    }
    for (const q of ["uill", "oe", "zoe%", "__", "文", "' or 1=1"].filter((typed) => typed.length > 1)) {
      expect([q, await search(q)]).toEqual([q, false]);
    }
    const payments = await read(managedPaymentsResponseSchema, finance, "GET /managed-payments", undefined, { query: `?q=made-up-${payment}` });
    expect(payments.items).toMatchObject([{ id: payment, order: { id }, studentName: "陳大文", state: "paid", method: "visa" }]);
  });

  it("filters and pages without losing or repeating one", async () => {
    const all: string[] = [];
    let cursor = "";
    do {
      const page = await read(managedRefundsResponseSchema, finance, "GET /managed-refunds", undefined, { query: `?limit=3${cursor}` });
      all.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor ? `&cursor=${page.nextCursor}` : "";
    } while (cursor);
    const known = await server.sql<{ id: string }>(
      `select id from app.refunds order by state not in ('requested', 'awaitingSecond', 'failed'),
        case when state in ('requested', 'awaitingSecond', 'failed') then requested_at end, requested_at desc, id`,
    );
    expect(all).toEqual(known.map(({ id }) => id));
    const count = async (query_: string) => (await read(managedOrdersResponseSchema, finance, "GET /managed-orders", undefined, { query: `?limit=100&${query_}` })).items;
    expect((await count("refunded=all")).every(({ refundedCents, totalCents }) => refundedCents === totalCents)).toBe(true);
    expect((await count("refunded=part")).every(({ refundedCents, totalCents }) => refundedCents > 0 && refundedCents < totalCents)).toBe(true);
    expect((await count("needsReview=true")).every(({ needsReview }) => needsReview)).toBe(true);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date());
    expect((await count(`from=${today}&to=${today}`)).length).toBeGreaterThan(0);
    expect(await count("to=2020-01-01")).toEqual([]);
  });
});

describe("comparing our records with the company's", () => {
  const compareNow = async () => {
    await server.sql("update app.job_clock set compared_at = clock_timestamp() - interval '25 hours'");
    await run();
  };

  it("finds a payment whose message was lost, and says once what does not fit", async () => {
    const waiting = await together(server, async (client) => {
      const order = await addOrder(client, person, [{ course: await publicCourse(server) }]);
      return { ...order, payment: await addPayment(client, order.id) };
    });
    const known = await buy(await idOf(server, "refund-other@example.invalid"));
    await together(server, async (client) => {
      await client.query("set local session_replication_role = replica");
      await client.query("update app.payments set created_at = created_at - interval '2 hours' where id = $1", [known.payment]);
    });
    const report = (paymentId: string, reference: string, amountCents: number): PaymentReport => ({ paymentId, reference, state: "paid", currency: "HKD", amountCents, method: "visa" });
    const nobody = "00000000-0000-0000-0000-000000000000";
    company.list = { payments: [report(waiting.payment, "found-by-comparing", 63_000), report(nobody, "made-by-hand", 5_000)], refunds: [{ refundId: nobody, try: 1, reference: "back-by-hand", state: "succeeded", currency: "HKD", amountCents: 100 }] };
    logLines.length = 0;
    await compareNow();
    expect((await orderOf(waiting.id)).state).toBe("paid");
    const events = () => logLines.flatMap((line) => /"event":"((?:payment|refund)\.\w+)"/.exec(line)?.[1] ?? []).sort();
    expect(events()).toEqual(["payment.missing", "payment.unknown", "refund.unknown"]);
    expect(await server.sql("select result from app.provider_events where payment_id = $1", [known.payment])).toEqual([{ result: "missing" }]);
    // The next day says nothing new.
    await compareNow();
    expect(events()).toHaveLength(3);
  });

  it("asks about a payment that never ended, and happens once a day", async () => {
    const { id, payment } = await together(server, async (client) => {
      const order = await addOrder(client, person, [{ course: await publicCourse(server) }]);
      const payment = await addPayment(client, order.id);
      await client.query("set local session_replication_role = replica");
      await client.query("update app.payments set created_at = created_at - interval '1 hour', closes_at = closes_at - interval '1 hour' where id = $1", [payment]);
      return { id: order.id, payment };
    });
    await run();
    expect((await managed(id)).state).toBe("awaitingPayment");
    company.payment = { paymentId: payment, reference: "asked", state: "paid", currency: "HKD", amountCents: 63_000, method: "fps" };
    await run();
    expect((await managed(id)).state).toBe("awaitingPayment");
    await Promise.all([compareNow(), run()]);
    expect((await managed(id)).state).toBe("paid");
  });
});
