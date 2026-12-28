import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { managedOrderSchema, managedRefundSchema } from "../../src/contracts/commerce-staff";
import {
  compensationRuleSchema, compensationRulesResponseSchema, disputeSchema, disputesResponseSchema, earningSchema, earningsResponseSchema, financeReportSchema, settlementProblemSchema,
  settlementProblemsResponseSchema, settlementSchema, settlementsResponseSchema, type Earning, type Settlement,
} from "../../src/contracts/finance";
import { managedTutorsResponseSchema } from "../../src/contracts/operations";
import type { DisputeEvidence } from "../../src/server/payments/company";
import { messageAboutDispute, messageAboutRefund, signatureOf } from "../support/simulated-payments";
import { origin, registerFully, startServer, type Browser, type TestServer } from "./browser";
import { sendFile } from "./file-records";
import { paidOrder, publicCourse, together } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

const company = vi.hoisted(() => ({ sent: [] as unknown[], fails: false, refuses: false }));
vi.mock("../../src/server/payments/simulated", async (original) => {
  const { CompanyRefused } = await import("../../src/server/companies/guarded");
  const { simulatedCompany } = await original<typeof import("../../src/server/payments/simulated")>();
  return {
    simulatedCompany: () => ({
      ...simulatedCompany(),
      sendEvidence: (evidence: unknown) => {
        company.sent.push(evidence);
        if (company.refuses) return Promise.reject(new CompanyRefused("Too many words"));
        return company.fails ? Promise.reject(new Error("The reply was lost")) : Promise.resolve();
      },
    }),
  };
});

const secret = "made-up-secret-for-tests-made-up-secret";
let server: TestServer;
let finance: Staff;
let second: Staff;
let support: Staff;
let tutor: Staff;
let otherTutor: Staff;
let student: Browser;
let person: string;

beforeAll(async () => {
  server = await startServer();
  [finance, second, support, tutor, otherTutor] = [
    await staffMember(server, "money-finance@example.invalid", "finance"), await staffMember(server, "money-second@example.invalid", "finance"),
    await staffMember(server, "money-support@example.invalid", "support"), await staffMember(server, "money-tutor@example.invalid", "tutor"),
    await staffMember(server, "money-other-tutor@example.invalid", "tutor"),
  ];
  student = await registerFully(server, "money-student@example.invalid");
  person = await idOf(server, "money-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(async () => {
  Object.assign(company, { sent: [], fails: false });
  await refreshProof(server);
});

const hongKong = (at: Date) => new Date(at.getTime() + 8 * 3_600_000);
const today = hongKong(new Date()).toISOString().slice(0, 10);
/** A day in the middle of a month before this one. */
const dayIn = (monthsAgo: number, day = 15) => new Date(Date.UTC(hongKong(new Date()).getUTCFullYear(), hongKong(new Date()).getUTCMonth() - monthsAgo, day, 4)).toISOString().slice(0, 10);

/** As if the money of this kind had come in on another day. */
const backdate = (payment: string, day: string, kind = "payment") =>
  together(server, async (client) => {
    await client.query("set local session_replication_role = replica");
    await client.query("update app.ledger_entries set recorded_at = ($2 || 'T04:00:00Z')::timestamptz where payment_id = $1 and kind = $3", [payment, day, kind]);
    if (kind === "payment") await client.query("update app.payments set paid_at = ($2 || 'T04:00:00Z')::timestamptz where id = $1", [payment, day]);
  });
/** A course that was this tutor's from the start. */
async function courseOf(owner: Staff): Promise<string> {
  const id = await publicCourse(server);
  await together(server, async (client) => {
    await client.query("update app.courses set owner_id = $2 where id = $1", [id, owner.id]);
    await client.query("set local session_replication_role = replica");
    await client.query("delete from app.course_owners where course_id = $1", [id]);
    await client.query("insert into app.course_owners (course_id, since, owner_id) values ($1, '2020-01-01', $2)", [id, owner.id]);
  });
  return id;
}

async function say(payment: string, state: "open" | "won" | "lost", changes: { reason?: string; answerBy?: string; reference?: string } = {}): Promise<number> {
  return tell(messageAboutDispute(payment, state, { paymentReference: `made-up-${payment}`, ...changes }));
}
async function tell(message: object): Promise<number> {
  const body = JSON.stringify(message);
  const { POST } = await import("../../src/app/api/v1/payment-messages/route");
  return (await POST(new Request(`${origin}/api/v1/payment-messages`, { method: "POST", body, headers: signatureOf(body, secret) }))).status;
}
const ledgerOf = (payment: string) => server.sql<{ kind: string; amount_cents: number }>("select kind, amount_cents from app.ledger_entries where payment_id = $1 order by recorded_at, id", [payment]);
const disputeOf = async (order: string) => (await read(disputesResponseSchema, finance.browser, "GET /disputes", undefined, { query: "?limit=100" })).items.find((item) => item.order.id === order)!;
const report = (from: string, to: string) => read(financeReportSchema, finance.browser, "GET /finance-report", undefined, { query: `?from=${from}&to=${to}` });
/** The rows of a file, by the names in its first one. */
async function exported(kind: string, from: string, to: string, staff = finance) {
  const response = await staff.browser.send("POST /exports", { kind, from, to, courseId: null, reason: "Made up" });
  expect(response.ok ? "" : await response.clone().text()).toBe("");
  const [names, ...rows] = (await response.text()).replace(/^\uFEFF/, "").trim().split("\r\n").map((line) => line.split(","));
  return rows.map((cells) => Object.fromEntries(cells.map((cell, index) => [names![index], cell])));
}
const sum = (rows: Record<string, unknown>[], name: string) => rows.reduce((total, row) => total + Number(row[name] ?? 0), 0);

describe("a dispute", () => {
  const words = "The student opened the lessons.";
  const evidence = (staff: Staff, id: string, version: number, text = words) => staff.browser.send("POST /disputes/[id]/evidence", { version, words: text }, { id });

  it("shows what the company said and how much was used, and is answered once", async () => {
    const { id: order, payment } = await paidOrder(server, person, [{ course: await publicCourse(server) }]);
    const answerBy = new Date(Date.now() + 5 * 86_400_000).toISOString();
    expect(await say(payment, "open", { reason: "The payer does not know this payment", answerBy })).toBe(200);
    const seen = await disputeOf(order);
    expect(seen).toMatchObject({ state: "open", amountCents: 63_000, reason: "The payer does not know this payment", answerBy, notes: [], canSendEvidence: true });
    expect(seen.facts.map(({ kind }) => kind)).toEqual(["orderedAt", "paidAt", "accessFrom", "lessonsOpened", "refundedCents"]);

    const key = crypto.randomUUID();
    const note = () => read(disputeSchema, finance.browser, "POST /disputes/[id]/notes", { text: "Asked the student." }, { id: seen.id, key });
    await note();
    expect((await note()).notes).toMatchObject([{ text: "Asked the student." }]);

    // Its answer is lost, and the same request sends it again under the same name.
    company.fails = true;
    expect(await refusal(evidence(finance, seen.id, 1))).toBe("PROVIDER_UNAVAILABLE");
    expect((await disputeOf(order)).state).toBe("open");
    company.fails = false;
    expect((await evidence(finance, seen.id, 1)).status).toBe(200);
    expect((await evidence(finance, seen.id, 1)).status).toBe(200);
    expect(company.sent).toHaveLength(2);
    const [first, again] = company.sent as DisputeEvidence[];
    expect(again).toMatchObject({ disputeId: first!.disputeId, words });
    expect(await disputeOf(order)).toMatchObject({ state: "evidenceSent", version: 2, canSendEvidence: false });
    expect(await refusal(evidence(finance, seen.id, 2, "Something else"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(evidence(second, seen.id, 1))).toBe("CONFLICT");
  });

  it("is answered with the same words until the company has them, by anyone in Finance", async () => {
    const { id: order, payment } = await paidOrder(server, person, [{ course: await publicCourse(server) }]);
    await say(payment, "open");
    const { id, ...before } = await disputeOf(order);
    expect(before).not.toHaveProperty("triedWords");
    company.fails = true;
    expect(await refusal(evidence(finance, id, 1))).toBe("PROVIDER_UNAVAILABLE");
    expect(await refusal(evidence(second, id, 1, "Something else"))).toBe("CONFLICT");
    expect(await disputeOf(order)).toMatchObject({ state: "open", canSendEvidence: true, triedWords: words });
    company.fails = false;
    // What we know has changed since, and what was sent has not.
    await server.sql("insert into app.dispute_notes (dispute_id, text) values ($1, 'Made up')", [id]);
    expect((await evidence(second, id, 1)).status).toBe(200);
    expect(company.sent).toHaveLength(2);
    expect(company.sent[1]).toEqual(company.sent[0]);
    expect(await disputeOf(order)).toMatchObject({ state: "evidenceSent", canSendEvidence: false });
    expect(await disputeOf(order)).not.toHaveProperty("triedWords");
  });

  it("lets other words be sent once the company refused the first ones", async () => {
    const { id: order, payment } = await paidOrder(server, person, [{ course: await publicCourse(server) }]);
    await say(payment, "open");
    const { id } = await disputeOf(order);
    company.refuses = true;
    expect(await refusal(evidence(finance, id, 1))).toBe("VALIDATION_FAILED, words INVALID_FORMAT");
    company.refuses = false;
    const free = await disputeOf(order);
    expect(free).toMatchObject({ state: "open", version: 2, canSendEvidence: true });
    expect(free).not.toHaveProperty("triedWords");
    // Whoever still looks at the dispute as it was has to look again.
    expect(await refusal(evidence(second, id, 1, "Shorter"))).toBe("CONFLICT");
    expect((await evidence(second, id, 2, "Shorter")).status).toBe(200);
    expect(company.sent.at(-1)).toMatchObject({ words: "Shorter" });
    expect(await disputeOf(order)).toMatchObject({ state: "evidenceSent" });
    // A refusal that arrives late takes back nothing that was sent.
    await server.sql("select set_config('app.person_id', $1, true), app.evidence_refused($2, 'Shorter', null)", [finance.id, id]);
    expect(await disputeOf(order)).toMatchObject({ state: "evidenceSent" });
  });

  it("takes an answer only from Finance, and in time", async () => {
    const { id: order, payment } = await paidOrder(server, person, [{ course: await publicCourse(server) }]);
    await say(payment, "open", { answerBy: new Date(Date.now() - 1000).toISOString() });
    const { id } = await disputeOf(order);
    expect(await refusal(evidence(finance, id, 1))).toBe("ACTION_FORBIDDEN");
    for (const [browser, refused] of [[support.browser, "FORBIDDEN"], [student, "FORBIDDEN"], [tutor.browser, "FORBIDDEN"]] as const) {
      expect(await refusal(browser.send("GET /disputes", undefined, {}))).toBe(refused);
      expect(await refusal(browser.send("GET /disputes/[id]", undefined, { id }))).toBe(refused);
      expect(await refusal(browser.send("POST /disputes/[id]/evidence", { version: 1, words }, { id }))).toBe(refused);
    }
    expect(await refusal(finance.browser.send("GET /disputes/[id]", undefined, { id: order }))).toBe("NOT_FOUND");
  });

  it("changes nothing while it is open or won, and ends the access once when it is lost", async () => {
    const [first, extra] = [await publicCourse(server), await publicCourse(server)];
    const bought = await paidOrder(server, person, [{ course: first, discount: 3_000 }, { course: extra, price: 20_000 }]);
    const accessOf = () => server.sql<{ over: boolean; ended_by: string | null }>("select withdrawn_at is not null as over, ended_by from app.course_access where line_id = any($1) order by id", [bought.lineIds]);
    await say(bought.payment, "open");
    expect(await accessOf()).toEqual([{ over: false, ended_by: null }, { over: false, ended_by: null }]);
    expect(await ledgerOf(bought.payment)).toHaveLength(1);
    // Two copies of the same message at once.
    await Promise.all([say(bought.payment, "lost"), say(bought.payment, "lost")]);
    expect(await accessOf()).toEqual([{ over: true, ended_by: "dispute" }, { over: true, ended_by: "dispute" }]);
    expect(await ledgerOf(bought.payment)).toEqual([{ kind: "payment", amount_cents: 80_000 }, { kind: "dispute", amount_cents: -80_000 }]);
    expect(await disputeOf(bought.id)).toMatchObject({ state: "lost", canSendEvidence: false });
    const shown = await read(managedOrderSchema, finance.browser, "GET /managed-orders/[id]", undefined, { id: bought.id });
    expect(shown.id).toBe(bought.id);
    expect(shown.ledger).toMatchObject([{ kind: "payment", amountCents: 80_000 }, { kind: "dispute", amountCents: -80_000 }]);

    const won = await paidOrder(server, person, [{ course: await publicCourse(server) }]);
    await say(won.payment, "open");
    await say(won.payment, "won");
    expect(await ledgerOf(won.payment)).toHaveLength(1);
    expect(await server.sql("select from app.course_access where line_id = any($1) and withdrawn_at is null", [won.lineIds])).toHaveLength(1);
  });
});

describe("a statement of the payment company", () => {
  const head = "payment_id,kind,amount_cents,fee_cents,currency,paid_on";
  let made = 0;
  const fileOf = (staff: Staff, text: string) => sendFile(staff.browser, { purpose: "settlementStatement", type: "text/csv", name: `statement-${++made}.csv`, bytes: Buffer.from(text) });
  const add = async (staff: Staff, text: string, payoutCents: number, key?: string) =>
    staff.browser.send("POST /settlements", { fileId: (await fileOf(staff, text)).id, reference: `Made up ${made}`, payoutCents }, { key });
  async function added(rows: string[], payoutCents: number): Promise<Settlement> {
    const response = await add(finance, [head, ...rows].join("\n"), payoutCents);
    expect(response.ok ? "" : await response.clone().text()).toBe("");
    return settlementSchema.parse(await response.json());
  }
  const problemsOf = async (id: string) => (await read(settlementProblemsResponseSchema, finance.browser, "GET /settlements/[id]/problems", undefined, { id, query: "?limit=100" })).items;
  const explain = (settlement: string, problemId: string, staff = finance) => staff.browser.send("PUT /settlements/[id]/problems/[problemId]", { explanation: "Made up reason" }, { parts: { id: settlement, problemId } });
  const accept = (id: string, version = 1, note: string | null = null, key?: string, staff = finance) => staff.browser.send("POST /settlements/[id]/accept", { version, note }, { id, key });

  it("matches the ledger, and is accepted once", async () => {
    const day = dayIn(5);
    const [one, two] = [await paidOrder(server, person, [{ course: await publicCourse(server) }]), await paidOrder(server, person, [{ course: await publicCourse(server), price: 10_000 }])];
    await backdate(one.payment, day);
    await backdate(two.payment, day);
    const unsettled = (await report(day, day)).unsettledCents;
    expect((await report(day, day)).total).toMatchObject({ feesCents: null, netCents: 73_000 });
    const rows = [`made-up-${one.payment},payment,63000,2100,HKD,${day}`, `${two.payment},payment,10000,400,HKD,${day}`];
    const settlement = await added(rows, 70_500);
    expect(settlement).toMatchObject({ state: "matched", from: day, to: day, lines: 2, paidCents: 73_000, refundedCents: 0, feeCents: 2_500, ledgerCents: 73_000, differenceCents: 0, canAccept: true, acceptedBy: null });
    // The same content in another file is the same statement.
    expect((await added(rows, 1)).id).toBe(settlement.id);
    const key = crypto.randomUUID();
    const replies = await Promise.all([accept(settlement.id, 1, null, key), accept(settlement.id, 1, null, key)]);
    expect(replies.map(({ status }) => status)).toEqual([200, 200]);
    expect(await refusal(accept(settlement.id, 1))).toBe("CONFLICT");
    expect(await refusal(accept(settlement.id, 2))).toBe("ACTION_FORBIDDEN");
    const after = await report(day, day);
    expect(after.total).toMatchObject({ feesCents: 2_500, netCents: 70_500 });
    expect(after.unsettledCents).toBe(unsettled - 73_000);
    expect(await exported("settlements", day, day)).toHaveLength(2);
  });

  it("names every difference, which stays after it was explained", async () => {
    const day = dayIn(6);
    const orders = [];
    for (const price of [10_000, 20_000, 30_000]) orders.push(await paidOrder(server, person, [{ course: await publicCourse(server), price }]));
    for (const { payment } of orders) await backdate(payment, day);
    const [good, wrong, missing] = orders.map(({ payment }) => payment);
    const settlement = await added([
      `made-up-${good},payment,10000,100,HKD,${day}`, `made-up-${good},payment,10000,100,HKD,${day}`, `made-up-${wrong},payment,19000,100,HKD,${day}`, `nobody-knows,refund,500,0,HKD,${day}`,
    ], 38_200);
    expect(settlement).toMatchObject({ state: "differs", paidCents: 39_000, refundedCents: 500, feeCents: 300, ledgerCents: 60_000, differenceCents: -21_500, canAccept: false });
    const problems = await problemsOf(settlement.id);
    expect(problems.map(({ why, payment, statementCents, ledgerCents }) => [why, payment, statementCents, ledgerCents])).toEqual([
      ["repeated", `made-up-${good}`, 10_000, null], ["amountDiffers", `made-up-${wrong}`, 19_000, 20_000], ["notInLedger", "nobody-knows", -500, null], ["notInStatement", `made-up-${missing}`, null, 30_000],
    ]);
    expect(problems.map(({ order }) => order?.id ?? null)).toEqual([orders[0]!.id, orders[1]!.id, null, orders[2]!.id]);
    expect(await refusal(accept(settlement.id))).toBe("ACTION_FORBIDDEN");
    for (const { id } of problems) expect(settlementProblemSchema.parse(await (await explain(settlement.id, id)).json()).explanation).toBe("Made up reason");
    expect(await refusal(accept(settlement.id))).toBe("VALIDATION_FAILED, note REQUIRED");
    const accepted = settlementSchema.parse(await (await accept(settlement.id, 1, "The bank keeps the rest")).json());
    expect(accepted).toMatchObject({ state: "accepted", differenceCents: -21_500, version: 2, canAccept: false });
    // The same words again change nothing. Others are too late.
    expect((await explain(settlement.id, problems[0]!.id)).status).toBe(200);
    expect(await refusal(finance.browser.send("PUT /settlements/[id]/problems/[problemId]", { explanation: "Another" }, { parts: { id: settlement.id, problemId: problems[0]!.id } }))).toBe("ACTION_FORBIDDEN");
    expect(await problemsOf(settlement.id)).toHaveLength(4);
  });

  it("refuses what it cannot read whole, and everyone but Finance", async () => {
    const day = dayIn(7);
    const wrong = [
      "payment_id,kind", head, `${head}\nx,payment,1.5,0,HKD,${day}`, `${head}\nx,payment,100,0,USD,${day}`, `${head}\nx,gift,100,0,HKD,${day}`, `${head}\nx,payment,100,0,HKD,2026-02-30`, `${head}\nx,payment,-100,0,HKD,${day}`,
    ];
    for (const text of wrong) expect(await refusal(add(finance, text, 0))).toBe("VALIDATION_FAILED, fileId INVALID_FORMAT");
    const file = await fileOf(finance, `${head}\nx,payment,100,0,HKD,${day}`);
    // Someone else's file is nobody's business.
    expect(await refusal(second.browser.send("POST /settlements", { fileId: file.id, reference: "Made up", payoutCents: 0 }))).toBe("VALIDATION_FAILED, fileId INVALID_FORMAT");
    const { items } = await read(settlementsResponseSchema, finance.browser, "GET /settlements", undefined, { query: "?limit=1" });
    expect(items).toHaveLength(1);
    for (const browser of [support.browser, tutor.browser, student]) {
      expect(await refusal(browser.send("GET /settlements"))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("GET /settlements/[id]/problems", undefined, { id: items[0]!.id }))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("POST /settlements/[id]/accept", { version: 1, note: null }, { id: items[0]!.id }))).toBe("FORBIDDEN");
    }
  });

  it("gives a line of the ledger to one of two statements that arrive together", async () => {
    const day = dayIn(8);
    const { payment } = await paidOrder(server, person, [{ course: await publicCourse(server) }]);
    await backdate(payment, day);
    const row = `made-up-${payment},payment,63000,0,HKD,${day}`;
    const [one, two] = await Promise.all([added([row], 63_000), added([row, `else-${made},payment,5,0,HKD,${day}`], 63_005)]);
    expect([one.id === two.id, [...await problemsOf(one.id), ...await problemsOf(two.id)].filter(({ why }) => why === "repeated").length]).toEqual([false, 1]);
  });
});

describe("the finance report", () => {
  it("is the sum of the ledger and of the file, with every cent of a bundle in one of its courses", async () => {
    const day = dayIn(9);
    const [bundle, one, two, three] = [await publicCourse(server, { type: "bundle" } as never), await publicCourse(server), await publicCourse(server), await publicCourse(server)];
    const bought = await paidOrder(server, person, [{ course: bundle, price: 10_000, discount: 1, gives: [one, two, three] }]);
    const lost = await paidOrder(server, person, [{ course: await publicCourse(server), price: 7_000 }]);
    await say(lost.payment, "lost");
    await backdate(bought.payment, day);
    await backdate(lost.payment, day);
    await backdate(lost.payment, day, "dispute");
    const told = await report(day, day);
    expect(told.total).toEqual({ orders: 2, salesCents: 17_000, discountCents: 1, refundedCents: 0, disputedCents: 7_000, otherCents: 0, feesCents: null, netCents: 9_999 });
    expect(told.days).toEqual([{ day, ...told.total }]);
    const parts = told.courses.filter(({ courseId }) => [one, two, three].includes(courseId));
    expect(parts.map(({ salesCents }) => salesCents).sort()).toEqual([3_333, 3_333, 3_334]);
    for (const group of [told.courses, told.methods]) expect(sum(group as never, "netCents")).toBe(9_999);
    const [ledger] = await server.sql<{ cents: string }>("select sum(amount_cents) as cents from app.ledger_entries where recorded_at >= ($1 || 'T00:00:00+08')::timestamptz and recorded_at < ($1 || 'T00:00:00+08')::timestamptz + interval '1 day'", [day]);
    expect(Number(ledger!.cents)).toBe(9_999);
    const rows = await exported("ledger", day, day);
    for (const name of ["salesCents", "discountCents", "refundedCents", "disputedCents", "otherCents", "netCents"] as const) expect([name, sum(rows, name)]).toEqual([name, told.total[name]]);
  });

  it("counts money once that was being paid back when the dispute was lost, whatever becomes of it", async () => {
    const pays = async (day: string) => {
      const [course, other] = [await publicCourse(server), await publicCourse(server)];
      const bought = await paidOrder(server, person, [{ course, price: 40_000 }, { course: other, price: 23_000 }]);
      const lines = [{ lineId: bought.lineIds[0], amountCents: 20_000 }];
      const { id, version } = await read(managedRefundSchema, finance.browser, "POST /managed-refunds", { orderId: bought.id, lines, note: "Agreed", message: null });
      await read(managedRefundSchema, second.browser, "POST /managed-refunds/[id]/actions", { action: "confirm", version, note: "Agreed" }, { id });
      await say(bought.payment, "lost");
      expect(await ledgerOf(bought.payment)).toEqual([{ kind: "payment", amount_cents: 63_000 }, { kind: "dispute", amount_cents: -43_000 }]);
      const settle = async () => {
        for (const kind of ["payment", "refund", "dispute"]) await backdate(bought.payment, day, kind);
        const { total, courses } = await report(day, day);
        return { total, courses: Object.fromEntries(courses.map((part) => [part.courseId === course ? "one" : "two", part.netCents])) };
      };
      return { ...bought, refund: id, settle };
    };
    const [failed, paid] = [await pays(dayIn(7, 3)), await pays(dayIn(7, 5))];
    // Two copies of the same message at once.
    const failure = messageAboutRefund(failed.refund, 20_000, "failed");
    expect(await Promise.all([tell(failure), tell(failure)])).toEqual([200, 200]);
    expect((await ledgerOf(failed.payment)).slice(1)).toEqual([{ kind: "dispute", amount_cents: -43_000 }, { kind: "dispute", amount_cents: -20_000 }]);
    // The company cannot have paid that money back as well.
    expect(await tell(messageAboutRefund(failed.refund, 20_000, "succeeded"))).toBe(200);
    expect(await ledgerOf(failed.payment)).toHaveLength(3);
    expect(await failed.settle()).toMatchObject({ total: { salesCents: 63_000, refundedCents: 0, disputedCents: 63_000, netCents: 0 }, courses: { one: 0, two: 0 } });

    expect(await tell(messageAboutRefund(paid.refund, 20_000, "succeeded"))).toBe(200);
    expect(await paid.settle()).toMatchObject({ total: { salesCents: 63_000, refundedCents: 20_000, disputedCents: 43_000, netCents: 0 }, courses: { one: 0, two: 0 } });
  });

  it("has every day, needs its role, and refuses a wrong range", async () => {
    const empty = await report("2020-01-01", "2020-01-03");
    expect(empty.days.map(({ day, netCents }) => [day, netCents])).toEqual([["2020-01-01", 0], ["2020-01-02", 0], ["2020-01-03", 0]]);
    expect(empty.total).toMatchObject({ orders: 0, netCents: 0 });
    expect(await refusal(finance.browser.send("GET /finance-report", undefined, { query: "?from=2020-01-03&to=2020-01-01" }))).toContain("VALIDATION_FAILED");
    for (const browser of [support.browser, tutor.browser, student]) expect(await refusal(browser.send("GET /finance-report", undefined, { query: `?from=${today}&to=${today}` }))).toBe("FORBIDDEN");
    for (const [staff, kind] of [[support, "ledger"], [support, "settlements"], [support, "earnings"], [finance, "learners"]] as const)
      expect(await refusal(staff.browser.send("POST /exports", { kind, from: today, to: today, courseId: null, reason: "Made up" }))).toBe("FORBIDDEN");
    expect((await exported("supportReport", today, today, support)).map(({ figure }) => figure)).toContain("opened");
  });
});

describe("what a tutor earns", () => {
  const rule = (changes: object = {}) => ({ tutorId: tutor.id, courseId: null, shareBasisPoints: 4_000, feesTakenOffFirst: false, startsOn: dayIn(12, 1), reason: "Agreed", ...changes });
  const addRule = (body: object, key?: string) => finance.browser.send("POST /compensation-rules", body, { key });
  const all = async (staff = finance, query = "?limit=100") => read(earningsResponseSchema, staff.browser, staff === finance ? "GET /earnings" : "GET /my-earnings", undefined, { query });
  const act = (earning: Earning, action: "approve" | "markPaid", changes: object = {}, staff = finance) =>
    staff.browser.send("POST /earnings/[id]/actions", { action, version: earning.version, paidOn: action === "markPaid" ? today : null, ...changes }, { id: earning.id });
  const monthOf = async (month: string, owner = tutor) => (await all()).items.find((item) => item.month === month && item.tutor.id === owner.id)!;

  it("is nothing before there is a rule", async () => {
    expect(await all()).toEqual({ items: [], nextCursor: null, hasRules: false });
    expect(await all(tutor)).toEqual({ items: [], nextCursor: null, hasRules: false });
  });

  it("follows the rule of the day of the sale, is approved once, and has a later refund in a later month", async () => {
    const [mine, theirs] = [await courseOf(tutor), await courseOf(otherTutor)];
    const [march, april] = [dayIn(3), dayIn(2)];
    const bought = await paidOrder(server, person, [{ course: mine, discount: 3_000 }, { course: theirs, price: 20_000 }]);
    await backdate(bought.payment, march);
    const key = crypto.randomUUID();
    // Finance finds the tutor in the list, and support finds nobody.
    expect((await read(managedTutorsResponseSchema, finance.browser, "GET /managed-tutors")).items.map(({ id }) => id)).toContain(tutor.id);
    expect(await refusal(support.browser.send("GET /managed-tutors"))).toBe("FORBIDDEN");
    const first = compensationRuleSchema.parse(await (await addRule(rule(), key)).json());
    expect((await (await addRule(rule(), key)).json()).id).toBe(first.id);
    expect(first).toMatchObject({ course: null, shareBasisPoints: 4_000 });
    // One for a course goes before the one for all.
    await addRule(rule({ courseId: mine, shareBasisPoints: 5_000 }));
    expect(await refusal(addRule(rule()))).toBe("VALIDATION_FAILED, startsOn INVALID_FORMAT");
    expect(await refusal(addRule(rule({ courseId: theirs, startsOn: today })))).toBe("VALIDATION_FAILED, courseId INVALID_FORMAT");
    expect(await refusal(addRule(rule({ tutorId: support.id })))).toBe("VALIDATION_FAILED, tutorId INVALID_FORMAT");
    expect((await read(compensationRulesResponseSchema, finance.browser, "GET /compensation-rules")).items).toHaveLength(2);

    const month = march.slice(0, 7);
    const working = await monthOf(month);
    expect(working).toMatchObject({ state: "working", salesCents: 60_000, refundsCents: 0, feesKnown: true, earnedCents: 30_000, actions: ["approve"], lines: [{ sold: 1, refunded: 0, shareBasisPoints: 5_000, earnedCents: 30_000 }] });
    expect((await all(tutor)).items).toMatchObject([{ id: working.id, earnedCents: 30_000, actions: [] }]);
    // Nobody has agreed anything with the other tutor, who sees nothing of this one.
    expect(await all(otherTutor)).toEqual({ items: [], nextCursor: null, hasRules: false });
    expect(await refusal(act(working, "approve", { version: 1 }))).toBe("CONFLICT");
    const replies = await Promise.all([act(working, "approve"), act(working, "approve")]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
    const approved = await monthOf(month);
    expect(approved).toMatchObject({ state: "approved", feesKnown: true, earnedCents: 30_000, actions: ["markPaid"] });
    // No rule for a month that is fixed.
    expect(await refusal(addRule(rule({ courseId: mine, shareBasisPoints: 1, startsOn: dayIn(3, 28) })))).toBe("VALIDATION_FAILED, startsOn INVALID_FORMAT");
    expect(await refusal(act(approved, "markPaid", { paidOn: "2999-01-01" }))).toBe("VALIDATION_FAILED, paidOn INVALID_FORMAT");
    expect(earningSchema.parse(await (await act(approved, "markPaid")).json())).toMatchObject({ state: "paid", paidOn: today, actions: [] });

    await say(bought.payment, "lost");
    await backdate(bought.payment, april, "dispute");
    expect(await monthOf(month)).toMatchObject({ state: "paid", earnedCents: 30_000 });
    expect(await monthOf(april.slice(0, 7))).toMatchObject({ state: "working", salesCents: 0, refundsCents: 60_000, earnedCents: -30_000 });
    expect(sum(await exported("earnings", march, april), "earnedCents")).toBe(0);
  });

  it("stays with the tutor who had the course, and waits for fees that come off first", async () => {
    const course = await courseOf(tutor);
    const day = dayIn(4);
    const early = await paidOrder(server, person, [{ course, price: 10_000 }]);
    await backdate(early.payment, day);
    await addRule({ ...rule({ tutorId: otherTutor.id, feesTakenOffFirst: true, shareBasisPoints: 10_000 }) });
    await server.sql("update app.courses set owner_id = $1 where id = $2", [otherTutor.id, course]);
    await paidOrder(server, await idOf(server, "money-second@example.invalid"), [{ course, price: 9_000 }]);
    expect(await monthOf(day.slice(0, 7))).toMatchObject({ salesCents: 10_000, earnedCents: 4_000 });
    const now = await monthOf(today.slice(0, 7), otherTutor);
    // This month is not over.
    expect(now).toMatchObject({ salesCents: 9_000, actions: [] });
    expect(await refusal(act(now, "approve"))).toBe("ACTION_FORBIDDEN");
  });

  it("is for Finance and that tutor only", async () => {
    const [first] = (await all()).items;
    for (const browser of [tutor.browser, support.browser, student]) {
      expect(await refusal(browser.send("GET /earnings"))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("GET /compensation-rules"))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("POST /compensation-rules", rule()))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("POST /earnings/[id]/actions", { action: "approve", version: 1, paidOn: null }, { id: first!.id }))).toBe("FORBIDDEN");
    }
    expect(await refusal(student.send("GET /my-earnings"))).toBe("FORBIDDEN");
    expect((await all(tutor)).items.every((item) => item.tutor.id === tutor.id)).toBe(true);

    // Finance needs a fresh proof for each of these.
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 day', second_step_confirmed_at = now() - interval '1 day' where second_step_confirmed_at is not null");
    expect(await refusal(finance.browser.send("POST /compensation-rules", rule({ startsOn: today })))).toMatch(/PASSWORD_REQUIRED|SECOND_STEP_REQUIRED/);
    expect(await refusal(act(first!, "approve"))).toMatch(/PASSWORD_REQUIRED|SECOND_STEP_REQUIRED/);
  });
});
