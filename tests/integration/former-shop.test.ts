import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import {
  comparisonProblemSchema, formerPurchaseSchema, formerPurchasesResponseSchema, migrationBatchesResponseSchema, migrationBatchSchema, migrationComparisonSchema, migrationOrderSchema, migrationOrdersResponseSchema, migrationProductSchema,
  migrationProductsResponseSchema, migrationReportColumns, migrationSchema, reversalSchema, type FormerPurchase, type MigrationBatch, type MigrationOrder, type OrderDecision,
} from "../../src/contracts/migration";
import { shopExport, shopTime, type MadeUpOrder } from "../support/shop-export";
import { registerFully, startServer, type Address, type Browser, type TestServer } from "./browser";
import { sendFile } from "./file-records";
import { paidOrder, publicBatch, publicCourse, student as addStudent } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let support: Staff;
let algebra: string;
let essay: string;
let count = 0;
const reason = "Made up";

beforeAll(async () => {
  server = await startServer({ SHOPIFY_STORE: "made-up.myshopify.com", SHOPIFY_CLIENT_ID: "made-up-client", SHOPIFY_CLIENT_SECRET: "made-up-client-secret" });
  [admin, support] = [await staffMember(server, "former-admin@example.invalid", "admin"), await staffMember(server, "former-support@example.invalid", "support")];
  [algebra, essay] = [await publicCourse(server), await publicCourse(server)];
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));
afterEach(() => vi.unstubAllGlobals());

const run = async () => (await import("../../src/server/jobs/run")).runJobs();
/** The jobs that the last request woke go on after its reply, and would take what a test sets up by hand. */
const jobsRest = () => new Promise((resolve) => setTimeout(resolve, 700));
const loseProof = () => server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 day'");
/** The server that answered does the work as well, so it may be at it still. */
async function settle(id: string): Promise<MigrationBatch> {
  for (let tries = 0; ; tries += 1) {
    await run();
    const batch = await look(id);
    if (!["checking", "importing", "reversing"].includes(batch.state) || tries === 100) return batch;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
const look = (id: string) => read(migrationBatchSchema, admin.browser, "GET /migration-batches/[id]", undefined, { id });
const overview = () => read(migrationSchema, admin.browser, "GET /migration");
async function setCutoff(at: string) {
  const { version } = await overview();
  return read(migrationSchema, admin.browser, "PUT /migration/cutoff", { version, cutoffAt: at, reason });
}
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();

const upload = (bytes: Buffer, name = "orders.csv") => sendFile(admin.browser, { purpose: "shopifyOrders", name, bytes });
async function add(orders: MadeUpOrder[] | Buffer): Promise<MigrationBatch> {
  const file = await upload(Buffer.isBuffer(orders) ? orders : shopExport(orders));
  const batch = await read(migrationBatchSchema, admin.browser, "POST /migration-batches", { source: "file", fileId: file.id });
  return settle(batch.id);
}
type Order = Omit<MadeUpOrder, "id">;
/** Orders and a product that no other test has, because there is one former shop. */
function own(orders: readonly Order[], sku = `SKU-${++count}`) {
  const base = ++count * 1000;
  return { sku, orders: orders.map((order, index) => ({ at: shopTime(10), ...order, id: String(base + index + 1), number: order.number ?? `#${base + index + 1}`, lines: (order.lines ?? [{}]).map((line) => ({ sku, name: `Course ${sku}`, ...line })) })) };
}
const productOf = async (q: string) => (await read(migrationProductsResponseSchema, admin.browser, "GET /migration-products", undefined, { query: `?q=${encodeURIComponent(q)}` })).items[0]!;
async function match(sku: string, courseId = algebra, access: object = { start: "orderPaid", days: 365 }) {
  const { id, version } = await productOf(sku);
  return read(migrationProductSchema, admin.browser, "PUT /migration-products/[id]", { state: "matched", version, courseId, access }, { id });
}
const actions = { recheck: "POST /migration-batches/[id]/recheck", pause: "POST /migration-batches/[id]/pause", resume: "POST /migration-batches/[id]/resume", import: "POST /migration-batches/[id]/import", open: "POST /migration-batches/[id]/open", reverse: "POST /migration-batches/[id]/reverse" } as const;
const send = ({ id, version, hash }: MigrationBatch, action: keyof typeof actions, changes: object = {}, key?: string) =>
  admin.browser.send(actions[action], { version, ...(action === "import" ? { hash } : action === "open" ? { note: null } : action === "reverse" ? { reason } : {}), ...changes }, { id, key });
async function act(id: string, action: keyof typeof actions, changes: object = {}): Promise<MigrationBatch> {
  const response = await send(await look(id), action, changes);
  if (!response.ok) throw new Error(`${action}: ${await refusal(response)}`);
  migrationBatchSchema.parse(await response.json());
  return settle(id);
}
const ordersOf = async (id: string, query = "") => (await read(migrationOrdersResponseSchema, admin.browser, "GET /migration-batches/[id]/orders", undefined, { id, query: `?limit=100${query}` })).items;
const comparison = (id: string) => read(migrationComparisonSchema, admin.browser, "GET /migration-batches/[id]/comparison", undefined, { id });
const sendDecision = ({ id, version }: MigrationOrder, decision: OrderDecision) => admin.browser.send("PUT /migration-orders/[id]/decision", { version, decision, reason }, { id });
async function decide(order: MigrationOrder, decision: OrderDecision): Promise<MigrationOrder> {
  const response = await sendDecision(order, decision);
  if (!response.ok) throw new Error(await refusal(response));
  return migrationOrderSchema.parse(await response.json());
}
const openTo = async (person: string) =>
  (await server.sql<{ course_id: string }>("select course_id from app.course_access where person_id = $1 and withdrawn_at is null and ends_at > now() order by created_at, id", [person])).map(({ course_id }) => course_id);
const mine = async (browser: Browser) => (await read(formerPurchasesResponseSchema, browser, "GET /former-purchases")).items;
const answer = (browser: Browser, { id, version }: FormerPurchase, given: "accept" | "decline" = "accept", key?: string) => browser.send("POST /former-purchases/[id]/answer", { version, answer: given }, { id, key });
async function buyer(email = `former-${++count}@example.invalid`) {
  return { email, browser: await registerFully(server, email), id: await idOf(server, email) };
}
/** Added, matched, checked and imported. */
async function imported(orders: readonly Order[], access?: object) {
  const made = own(orders);
  const { id } = await add(made.orders);
  await match(made.sku, algebra, access);
  await setCutoff(tomorrow());
  await act(id, "recheck");
  return { ...made, id, batch: await act(id, "import") };
}
async function opened(orders: readonly Order[], access?: object) {
  const made = await imported(orders, access);
  return { ...made, batch: await act(made.id, "open") };
}

describe("who may do it", () => {
  it("is only for a Super admin, also in the database", async () => {
    const id = crypto.randomUUID();
    const student = await buyer();
    const asked = Object.values(actions).map((address): [Address, unknown] => [address, {}]);
    for (const [address, body] of [...asked, ["GET /migration"], ["PUT /migration/cutoff", {}], ["GET /migration-products"], ["GET /migration-batches"], ["POST /migration-batches", {}], ["GET /migration-batches/[id]/report"], ["PUT /migration-orders/[id]/decision", {}]] as [Address, unknown?][]) {
      for (const { browser } of [support, student]) expect(await refusal(browser.send(address, body, { id })), address).toBe("FORBIDDEN");
    }
    expect(await refusal(admin.browser.send("GET /former-purchases"))).toBe("ACTION_FORBIDDEN");
    const { asPerson } = await import("../../src/server/database/access");
    const { sql } = await import("kysely");
    for (const view of ["app.managed_former_batches", "app.managed_former_products", "app.show_former_shop('made-up.myshopify.com')"]) {
      const { rows } = await asPerson(support.id, (transaction) => sql<{ rows: number }>`select count(*)::integer as rows from ${sql.raw(view)}`.execute(transaction));
      expect(rows[0]!.rows, view).toBe(0);
    }
    await expect(asPerson(support.id, (transaction) => sql`select app.add_former_batch('made-up.myshopify.com', null, null, '2026-01-01', '2026-01-02', false, 'made-up')`.execute(transaction))).rejects.toMatchObject({ code: "DS403" });
  });
});

describe("checking", () => {
  it("counts everything, says what stops each order, and changes nothing", async () => {
    const student = await buyer();
    const before = await server.sql("select (select count(*) from app.notifications) as notices, (select count(*) from app.outbox) as emails, (select count(*) from app.course_access) as access");
    const { sku, orders } = own([
      { email: student.email }, { email: "b@example.invalid", state: "refunded", refunded: "630.00" }, { email: "c@example.invalid", total: "88.00", currency: "USD" }, { email: "d@example.invalid", state: "pending", at: "" }, { email: "e@example.invalid", cancelledAt: "2026-01-06 10:00:00 +0800" },
      { email: "f@example.invalid", total: "1,000" }, { email: "", note: "Words nobody may see" }, { email: "h@example.invalid", state: "partially_refunded", refunded: "30.00" }, { email: "i@example.invalid", at: "2019-01-05 10:00:00 +0800" }, { email: "j@example.invalid", at: "" },
    ]);
    const found = await add(orders);
    expect(found).toMatchObject({ state: "checked", source: "file", fileName: "orders.csv", found: { rows: 10, orders: 10, buyers: 9, products: 1, refunds: 2, withoutEmail: 1, withNote: 1 }, counts: { needsDecision: 6, ready: 1, leftOut: 2, rejected: 1 }, progress: { done: 0, total: 1 } });
    expect(found.totals).toEqual([{ currency: "HKD", orders: 8, paidCents: 504_000, refundedCents: 66_000 }, { currency: "USD", orders: 1, paidCents: 8_800, refundedCents: 0 }]);
    expect(await productOf(sku)).toMatchObject({ state: "waiting", orders: 10, course: null, canChange: true, title: `Course ${sku}` });

    await match(sku);
    await setCutoff(tomorrow());
    const outdated = await look(found.id);
    expect(outdated).toMatchObject({ state: "outdated", actions: ["recheck"] });
    const checked = await act(found.id, "recheck");
    expect(checked).toMatchObject({ state: "checked", actions: ["recheck", "import"], counts: { ready: 5, needsDecision: 2, leftOut: 2, rejected: 1 } });
    expect(checked.hash).not.toBe(found.hash);
    const list = await ordersOf(found.id);
    expect(list.map(({ outcome, exceptions, payment }) => [outcome, payment, ...exceptions])).toEqual([
      ["ready", "paid"], ["ready", "refunded"], ["ready", "paid", "otherCurrency"], ["leftOut", "pending"], ["leftOut", "cancelled"], ["rejected", "paid", "invalidRow"], ["needsDecision", "paid", "noEmail", "buyerNotLearner"], ["ready", "partlyRefunded", "partlyRefunded"],
      ["ready", "paid", "accessOver"], ["needsDecision", "unknown", "paymentUnknown"],
    ]);
    expect(list[0]).toMatchObject({ buyer: "f•••@example.invalid", rows: [2], learner: { id: student.id }, acceptance: "notAsked", choices: ["buyer", "learner", "invite", "recordOnly", "leaveOut"], lines: [{ quantity: 1 }] });
    expect(new Date(list[0]!.lines[0]!.endsAt!).getTime() - new Date(list[0]!.paidAt!).getTime()).toBe(365 * 86_400_000);
    expect((await ordersOf(found.id, "&exception=noEmail")).map(({ sourceNumber }) => sourceNumber)).toEqual([orders[6]!.number]);
    expect((await ordersOf(found.id, "&outcome=rejected"))[0]).toMatchObject({ paidCents: null, choices: [] });
    expect(await ordersOf(found.id, "&q=%25")).toEqual([]);
    const first = await read(migrationOrdersResponseSchema, admin.browser, "GET /migration-batches/[id]/orders", undefined, { id: found.id, query: "?limit=4" });
    const second = await read(migrationOrdersResponseSchema, admin.browser, "GET /migration-batches/[id]/orders", undefined, { id: found.id, query: `?limit=100&cursor=${first.nextCursor}` });
    expect([...first.items, ...second.items]).toEqual(list);

    expect(await server.sql("select (select count(*) from app.notifications) as notices, (select count(*) from app.outbox) as emails, (select count(*) from app.course_access) as access")).toEqual(before);
    expect(JSON.stringify(await server.sql("select * from app.former_orders where batch_id = $1", [found.id]))).not.toContain("Words nobody");
    expect(JSON.stringify([list, checked])).not.toMatch(/former-\d+@/);
  });

  it("leaves what was paid after the cutoff for later", async () => {
    const { sku, orders } = own([{ email: "late@example.invalid", at: shopTime(1) }, { email: "early@example.invalid" }]);
    const { id } = await add(orders);
    await match(sku);
    await setCutoff(new Date(Date.now() - 5 * 86_400_000).toISOString());
    await act(id, "recheck");
    expect((await ordersOf(id)).map(({ outcome, exceptions }) => [outcome, ...exceptions])).toEqual([["leftOut", "afterCutoff"], ["ready"]]);
    await setCutoff(tomorrow());
  });

  it("says that a file cannot be read, and is the same batch for the same content", async () => {
    const wrong = await add(Buffer.from("Name,Email\n#1,a@example.invalid\n"));
    expect(wrong).toMatchObject({ state: "unreadable", actions: [], hash: null, found: { orders: 0 } });
    const { orders } = own([{ email: "same@example.invalid" }]);
    const first = await add(orders);
    const other = await upload(shopExport(orders), "another-name.csv");
    const [one, two] = await Promise.all([1, 2].map(() => read(migrationBatchSchema, admin.browser, "POST /migration-batches", { source: "file", fileId: other.id })));
    expect([one!.id, two!.id]).toEqual([first.id, first.id]);
    expect(await refusal(admin.browser.send("POST /migration-batches", { source: "file", fileId: crypto.randomUUID() }))).toBe("VALIDATION_FAILED, fileId INVALID_FORMAT");
    const { nextCursor } = await read(migrationBatchesResponseSchema, admin.browser, "GET /migration-batches", undefined, { query: "?limit=1" });
    expect(nextCursor).not.toBeNull();
  });

  it("goes on with a file whose reading was cut short", async () => {
    const { orders } = own([{ email: "a@example.invalid" }, { email: "b@example.invalid" }]);
    const { id } = await add(orders);
    await server.sql("alter table app.former_orders disable trigger fixed");
    await server.sql("delete from app.former_orders where batch_id = $1 and position = 2", [id]);
    await server.sql("alter table app.former_orders enable trigger fixed");
    await server.sql("update app.former_batches set state = 'checking', read_at = null, tried_at = now() where id = $1", [id]);
    await run();
    // The other server may still be at it.
    expect((await look(id)).state).toBe("checking");
    await server.sql("update app.former_batches set tried_at = now() - interval '3 minutes' where id = $1", [id]);
    await run();
    expect(await look(id)).toMatchObject({ state: "checked", found: { orders: 2 } });
  });

  it("asks a person about every sign that someone else learns, or that it is there twice", async () => {
    const at = shopTime(9);
    const { sku, orders } = own([
      { email: "p@example.invalid", lines: [{ quantity: 2 }] }, { email: "q@example.invalid", note: "For my son" }, { email: "twin@example.invalid", at }, { email: "twin@example.invalid", at }, { email: "again@example.invalid", number: "#SAME" }, { email: "again@example.invalid", number: "#SAME" },
    ]);
    const { id } = await add(orders);
    await match(sku);
    await act(id, "recheck");
    const list = await ordersOf(id);
    expect(list.map(({ outcome, exceptions }) => [outcome, ...exceptions])).toEqual([
      ["needsDecision", "buyerNotLearner"], ["needsDecision", "buyerNotLearner"], ["ready"], ["needsDecision", "possibleDuplicate", "buyerNotLearner"], ["ready"], ["duplicate"],
    ]);
    expect(await refusal(sendDecision(list[3]!, { kind: "sameAs", sourceNumber: "#nowhere" }))).toBe("VALIDATION_FAILED, decision.sourceNumber INVALID_FORMAT");
    expect(await refusal(sendDecision(list[3]!, { kind: "takeOver" }))).toBe("VALIDATION_FAILED, decision.kind INVALID_FORMAT");
    expect(await refusal(sendDecision(list[0]!, { kind: "learner", learnerId: support.id }))).toBe("VALIDATION_FAILED, decision.learnerId INVALID_FORMAT");
    expect(await refusal(sendDecision(list[5]!, { kind: "recordOnly" }))).toBe("ACTION_FORBIDDEN");
    await loseProof();
    expect(await refusal(sendDecision(list[3]!, { kind: "recordOnly" }))).toBe("PASSWORD_REQUIRED");
    await refreshProof(server);
    expect(await decide(list[3]!, { kind: "sameAs", sourceNumber: list[2]!.sourceNumber })).toMatchObject({ version: 2, reason, decision: { kind: "sameAs" } });
    expect(await refusal(sendDecision(list[3]!, { kind: "recordOnly" }))).toBe("CONFLICT");
    await decide(list[1]!, { kind: "invite", email: "child@example.invalid" });
    expect((await look(id)).state).toBe("outdated");
    await act(id, "recheck");
    const after = await ordersOf(id);
    expect(after.map(({ outcome }) => outcome)).toEqual(["needsDecision", "ready", "ready", "duplicate", "ready", "duplicate"]);
    expect(after[1]).toMatchObject({ learner: { id: null, label: "c•••@example.invalid" }, decision: { kind: "invite", email: "child@example.invalid" } });
  });
});

describe("importing", () => {
  it("names what was checked, needs a fresh password, and gives nobody anything yet", async () => {
    const student = await buyer();
    const { sku, orders } = own([{ email: student.email }]);
    const { id } = await add(orders);
    await match(sku);
    const ready = await act(id, "recheck");
    await loseProof();
    for (const action of ["import", "reverse"] as const) expect(await refusal(send(ready, action))).toMatch(/PASSWORD_REQUIRED|ACTION_FORBIDDEN/);
    await refreshProof(server);
    expect(await refusal(send(ready, "import", { hash: "0".repeat(64) }))).toBe("CONFLICT");
    expect((await look(id)).state).toBe("checked");

    // Another batch of the same buyer is imported in between, which no page could know.
    const other = own([{ email: student.email }]);
    const added = await add(other.orders);
    await match(other.sku);
    await act(added.id, "recheck");
    await act(added.id, "import");
    expect(await refusal(send(ready, "import"))).toBe("CONFLICT");
    expect((await look(id)).state).toBe("outdated");
    await act(id, "recheck");
    const [order] = await ordersOf(id);
    expect(order).toMatchObject({ outcome: "needsDecision", exceptions: ["buyerNotLearner"] });
    await decide(order!, { kind: "buyer" });
    const again = await act(id, "recheck");

    const key = crypto.randomUUID();
    const answers = await Promise.all(Array.from({ length: 5 }, () => send(again, "import", {}, key)));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    await run();
    expect(await look(id)).toMatchObject({ state: "imported", counts: { imported: 1 }, progress: { done: 1, total: 1 }, actions: ["open", "reverse"] });
    expect(await openTo(student.id)).toEqual([]);
    expect(await mine(student.browser)).toEqual([]);
    expect(await productOf(sku)).toMatchObject({ canChange: false });
    // None of the money is ours.
    expect(await server.sql("select 1 from app.orders union all select 1 from app.payments union all select 1 from app.ledger_entries")).toEqual([]);
  });

  it("imports one batch at a time, and stops and goes on where someone says", async () => {
    const { sku, orders } = own(Array.from({ length: 5 }, (_, index) => ({ email: `step-${index}@example.invalid` })));
    const { id } = await add(orders);
    await match(sku);
    const ready = await act(id, "recheck");
    await jobsRest();
    await server.sql("update app.former_batches set state = 'importing', version = version + 1, imported_by = $2 where id = $1", [id, admin.id]);
    const { jobsDatabase } = await import("../../src/server/database/access");
    const { sql } = await import("kysely");
    // Two servers at once: one of them finds the other at work.
    await Promise.all([1, 2].map(() => sql`select app.run_former_batch(2)`.execute(jobsDatabase())));
    const paused = migrationBatchSchema.parse(await (await send({ ...ready, version: ready.version + 1 }, "pause")).json());
    expect(paused.actions).toEqual(["resume", "reverse"]);
    expect([2, 4]).toContain(paused.counts.imported);
    await run();
    expect((await look(id)).counts).toEqual(paused.counts);
    expect(await act(id, "resume")).toMatchObject({ state: "imported", counts: { imported: 5, ready: 0 }, progress: { done: 5, total: 5 } });
    expect(await server.sql("select 1 from app.former_records where batch_id = $1", [id])).toHaveLength(5);
  });

  it("goes past an order that cannot be written, and tries it again", async () => {
    const { sku, orders } = own([{ email: "bad@example.invalid" }, { email: "good@example.invalid" }]);
    const { id } = await add(orders);
    await match(sku);
    await act(id, "recheck");
    await server.sql(`create function app.made_up_failure() returns trigger language plpgsql as $$ begin if new.number = '${orders[0]!.number}' then raise 'made up'; end if; return new; end $$`);
    await server.sql("create trigger made_up before insert on app.former_records for each row execute function app.made_up_failure()");
    expect(await act(id, "import")).toMatchObject({ state: "imported", counts: { imported: 1, failed: 1 }, actions: ["resume", "open", "reverse"] });
    await server.sql("drop trigger made_up on app.former_records");
    expect(await act(id, "resume")).toMatchObject({ counts: { imported: 2, failed: 0 } });
  });

  it("knows every order that is here, and imports only what is new", async () => {
    const made = own([{ email: "first@example.invalid" }, { email: "second@example.invalid", state: "pending", at: "" }]);
    const { id } = await add(made.orders);
    await match(made.sku);
    await act(id, "recheck");
    await act(id, "import");
    await act(id, "open");
    // The same file once more, and a later one in which the second order was paid.
    const same = await add(made.orders);
    expect(same.id).not.toBe(id);
    expect(same).toMatchObject({ counts: { duplicate: 1, leftOut: 1, ready: 0 }, actions: ["recheck"] });
    const later = await add([made.orders[0]!, { ...made.orders[1]!, state: "paid", at: shopTime(2) }]);
    expect(later).toMatchObject({ counts: { duplicate: 1, ready: 1 } });
    await act(later.id, "import");
    expect(await server.sql("select 1 from app.former_records where number = any ($1)", [made.orders.map(({ number }) => number)])).toHaveLength(2);
  });
});

describe("comparing and opening", () => {
  it("shows both sides, and opens only once each difference has its reason", async () => {
    const [one, parent] = [await buyer(), await buyer()];
    const { sku, orders } = own([{ email: one.email }, { email: "left@example.invalid", total: "100.00" }, { email: "undecided@example.invalid", note: "x" }, { email: parent.email, lines: [{ quantity: 2 }] }]);
    const { id } = await add(orders);
    await match(sku);
    await act(id, "recheck");
    const list = await ordersOf(id);
    await decide(list[1]!, { kind: "leaveOut" });
    await decide(list[3]!, { kind: "buyer" });
    await act(id, "recheck");
    const batch = await act(id, "import");
    const shown = await comparison(id);
    expect(shown.isBalanced).toBe(false);
    expect(shown.sums).toEqual([
      { what: "orders", currency: "HKD", source: 4, here: 2, difference: -2 }, { what: "paid", currency: "HKD", source: 199_000, here: 126_000, difference: -73_000 }, { what: "refunded", currency: "HKD", source: 0, here: 0, difference: 0 },
      { what: "access", currency: null, source: 3, here: 2, difference: -1 }, { what: "accessDays", currency: null, source: 1095, here: 730, difference: -365 },
    ]);
    expect(shown.problems.map(({ why, sourceNumber, explanation }) => [why, sourceNumber, explanation])).toEqual([["missingHere", orders[2]!.number, null], ["accessDiffers", orders[3]!.number, null], ["missingHere", orders[1]!.number, reason]]);
    expect(await refusal(send(batch, "open", { note: "Known" }))).toBe("ACTION_FORBIDDEN");
    const explain = (problemId: string) => admin.browser.send("PUT /migration-batches/[id]/comparison/problems/[problemId]", { explanation: "Told the buyer" }, { id, parts: { problemId } });
    expect(await refusal(explain(crypto.randomUUID()))).toBe("NOT_FOUND");
    for (const problem of shown.problems.filter(({ explanation }) => !explanation)) expect(comparisonProblemSchema.parse(await (await explain(problem.id)).json())).toEqual({ ...problem, explanation: "Told the buyer" });
    expect(await refusal(send(batch, "open"))).toBe("VALIDATION_FAILED, note REQUIRED");
    await loseProof();
    expect(await refusal(send(batch, "open", { note: "Known" }))).toBe("PASSWORD_REQUIRED");
    await refreshProof(server);
    expect(await act(id, "open", { note: "Known" })).toMatchObject({ state: "opened", actions: ["reverse"] });
    expect(await mine(one.browser)).toHaveLength(1);
  });

  it("finds an order that was changed here, and one that is here without its source", async () => {
    const { id, orders } = await imported([{ email: "x1@example.invalid" }, { email: "x2@example.invalid" }]);
    expect((await comparison(id)).isBalanced).toBe(true);
    await server.sql("update app.former_records set paid_cents = 1, refunded_cents = 5 where batch_id = $1 and number = $2", [id, orders[0]!.number]);
    await server.sql("update app.former_records set number = '#elsewhere' where batch_id = $1 and number = $2", [id, orders[1]!.number]);
    expect((await comparison(id)).problems.map(({ why, source, here }) => [why, source, here]).sort()).toEqual([["missingHere", "HKD 630.00", null], ["missingInSource", null, "HKD 630.00"], ["paidDiffers", "HKD 630.00", "HKD 0.01"], ["refundDiffers", "HKD 0.00", "HKD 0.05"]]);
  });
});

describe("the student", () => {
  it("gives a course only to whoever accepts with the verified address, once", async () => {
    const [early, stranger] = [await buyer(), await buyer()];
    const late = `former-late-${++count}@example.invalid`;
    const { id } = await opened([{ email: early.email.toUpperCase() }, { email: late }]);
    expect(await openTo(early.id)).toEqual([]);
    const [waiting] = await mine(early.browser);
    expect(waiting).toMatchObject({ state: "waiting", courses: [{ id: algebra, access: { kind: "until" } }] });
    // It says neither who paid nor how much.
    expect(JSON.stringify(waiting)).not.toMatch(/630|#|@/);
    const notices = await read(notificationsResponseSchema, early.browser, "GET /notifications", undefined, { query: "?locale=en" });
    expect(notices.items.filter(({ notice }) => notice.kind === "courseWaiting")).toHaveLength(1);
    expect(await refusal(answer(stranger.browser, waiting!))).toBe("NOT_FOUND");
    expect(await refusal(answer(early.browser, { ...waiting!, version: waiting!.version - 1 }))).toBe("CONFLICT");
    const answers = await Promise.all(Array.from({ length: 5 }, () => answer(early.browser, waiting!)));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    expect(formerPurchaseSchema.parse(await answers[0]!.json())).toMatchObject({ state: "accepted" });
    expect(await openTo(early.id)).toEqual([algebra]);
    expect(await refusal(answer(early.browser, { ...waiting!, version: waiting!.version + 1 }, "decline"))).toBe("ACTION_FORBIDDEN");
    // Whoever registers later finds it too.
    const browser = await registerFully(server, late);
    await answer(browser, (await mine(browser))[0]!);
    expect(await openTo(await idOf(server, late))).toEqual([algebra]);
    expect((await ordersOf(id)).map(({ acceptance, choices }) => [acceptance, choices.length])).toEqual([["accepted", 0], ["accepted", 0]]);
    // In a rehearsal nobody gets an email.
    expect(await server.sql("select 1 from app.letters")).toEqual([]);
  });

  it("asks the child when the parent says that it is not for them", async () => {
    const [parent, child] = [await buyer(), await buyer()];
    const { id } = await opened([{ email: parent.email }], { start: "opened", days: 30 });
    const [waiting] = await mine(parent.browser);
    expect(waiting!.courses[0]!.access).toEqual({ kind: "days", days: 30 });
    expect(await refusal(sendDecision((await ordersOf(id))[0]!, { kind: "learner", learnerId: child.id }))).toBe("ACTION_FORBIDDEN");
    await answer(parent.browser, waiting!, "decline");
    const [order] = await ordersOf(id);
    expect(order).toMatchObject({ acceptance: "declined", choices: ["learner", "invite", "recordOnly"] });
    expect(await decide(order!, { kind: "learner", learnerId: child.id })).toMatchObject({ acceptance: "waiting", learner: { id: child.id } });
    expect(await mine(parent.browser)).toEqual([]);
    await answer(child.browser, (await mine(child.browser))[0]!);
    const [{ days }] = (await server.sql<{ days: number }>("select extract(epoch from ends_at - starts_at)::integer / 86400 as days from app.course_access where person_id = $1", [child.id])) as [{ days: number }];
    expect(days).toBe(30);
    expect(await openTo(parent.id)).toEqual([]);
  });

  it("lets nobody accept after the last day, and reminds a week before", async () => {
    const student = await buyer();
    const { id } = await opened([{ email: student.email }]);
    const [waiting] = await mine(student.browser);
    await server.sql("update app.former_records set answer_by = now() + interval '6 days', asked_at = now() - interval '24 days' where batch_id = $1", [id]);
    await server.sql("select app.remind_former_buyers('7 days', true)");
    await server.sql("select app.remind_former_buyers('7 days', true)");
    expect(await server.sql("select detail ->> 'isReminder' as again from app.letters where email = $1", [student.email])).toEqual([{ again: "true" }]);
    await run();
    const { readSimulatedMessages } = await import("../support/simulated-messages");
    const letters = readSimulatedMessages(server.messages, student.email).filter(({ kind }) => kind === "courseWaiting");
    expect(letters).toMatchObject([{ from: "former", isReminder: true }]);
    expect(JSON.stringify(letters)).not.toMatch(/Course|#/);
    await server.sql("update app.former_records set answer_by = now() - interval '1 second' where batch_id = $1", [id]);
    expect(await refusal(answer(student.browser, waiting!))).toBe("ACTION_FORBIDDEN");
    expect(await mine(student.browser)).toMatchObject([{ state: "expired" }]);
    expect((await ordersOf(id))[0]).toMatchObject({ acceptance: "expired", choices: ["learner", "invite", "recordOnly"] });
  });
});

describe("what changed in the shop since", () => {
  it("ends the access after a full refund there, if someone takes it over", async () => {
    const student = await buyer();
    const { orders } = await opened([{ email: student.email }]);
    await answer(student.browser, (await mine(student.browser))[0]!);
    const later = await add([{ ...orders[0]!, state: "refunded", refunded: "630.00" }]);
    const [order] = await ordersOf(later.id);
    expect(order).toMatchObject({ outcome: "needsDecision", exceptions: ["changedSince"], choices: ["takeOver", "leaveOut"] });
    await decide(order!, { kind: "takeOver" });
    await act(later.id, "recheck");
    expect(await openTo(student.id)).toEqual([algebra]);
    await act(later.id, "import");
    expect(await openTo(student.id)).toEqual([]);
    expect(await server.sql("select refunded_cents::integer as refunded from app.former_records where number = $1", [orders[0]!.number])).toEqual([{ refunded: 63_000 }]);
  });
});

describe("taking a batch back", () => {
  it("ends only what it gave, and says first what stays", async () => {
    const [plain, extended, bought] = [await buyer(), await buyer(), await buyer()];
    const { id, orders } = await opened([{ email: plain.email }, { email: extended.email }, { email: bought.email }, { email: "nobody@example.invalid" }]);
    for (const person of [plain, extended, bought]) await answer(person.browser, (await mine(person.browser))[0]!);
    await server.sql("update app.course_access set ends_at = ends_at + interval '30 days', version = version + 1 where person_id = $1", [extended.id]);
    await paidOrder(server, bought.id, [{ course: algebra }]);
    await server.sql("insert into app.course_access (person_id, course_id, line_id, starts_at, ends_at) select $1, course_id, order_lines.id, now(), now() + interval '9 days' from app.order_lines join app.orders on orders.id = order_id where person_id = $1 and not exists (select from app.course_access where line_id = order_lines.id)", [bought.id]);
    const preview = await read(reversalSchema, admin.browser, "GET /migration-batches/[id]/reversal", undefined, { id });
    expect(preview).toEqual({ orders: 2, access: 1, invitations: 1, kept: [{ sourceNumber: orders[1]!.number, why: "extendedHere" }, { sourceNumber: orders[2]!.number, why: "alsoBoughtHere" }] });
    await loseProof();
    expect(await refusal(send(await look(id), "reverse"))).toBe("PASSWORD_REQUIRED");
    await refreshProof(server);
    const reversed = await act(id, "reverse");
    expect(reversed).toMatchObject({ state: "reversed", counts: { reversed: 2, kept: 2, imported: 0 }, progress: { done: 4, total: 4 }, actions: [] });
    expect([await openTo(plain.id), (await openTo(extended.id)).length, (await openTo(bought.id)).length]).toEqual([[], 1, 2]);
    // The same file can be added again, and what was taken back counts as new.
    const again = await add(orders);
    expect(again.id).not.toBe(id);
    expect(again).toMatchObject({ state: "checked", counts: { ready: 2, duplicate: 2 } });
  });

  it("can be done to a batch that stopped halfway", async () => {
    const { sku, orders } = own([{ email: "half-1@example.invalid" }, { email: "half-2@example.invalid" }]);
    const { id } = await add(orders);
    await match(sku);
    await act(id, "recheck");
    await jobsRest();
    await server.sql("update app.former_batches set state = 'importing', imported_by = $2 where id = $1", [id, admin.id]);
    const { jobsDatabase } = await import("../../src/server/database/access");
    const { sql } = await import("kysely");
    await sql`select app.run_former_batch(1)`.execute(jobsDatabase());
    const response = await send(await look(id), "pause");
    expect(response.status).toBe(200);
    expect(await act(id, "reverse")).toMatchObject({ state: "reversed", counts: { reversed: 1, ready: 1 }, progress: { done: 1, total: 1 } });
  });
});

describe("the report and personal data", () => {
  it("has one line for each order, without an address or a name", async () => {
    const { id, orders } = await imported([{ email: "report@example.invalid", number: "=1+1" }, { email: "", number: "#R2" }]);
    const response = await admin.browser.send("GET /migration-batches/[id]/report", undefined, { id });
    const text = await response.text();
    const lines = text.replace("\uFEFF", "").trim().split("\r\n");
    expect(lines).toEqual([migrationReportColumns.join(","), "'=1+1,imported,,,HKD,63000,0,notAsked", "#R2,needsDecision,noEmail,,HKD,63000,0,notAsked"]);
    expect(orders).toHaveLength(2);
  });

  it("deletes the file and the addresses when their days are over", async () => {
    const { id } = await opened([{ email: `gone-${++count}@example.invalid` }]);
    const [{ file_id: file }] = (await server.sql<{ file_id: string }>("select file_id from app.former_batches where id = $1", [id])) as [{ file_id: string }];
    await run();
    expect(await server.sql("select 1 from app.files where id = $1", [file])).toHaveLength(1);
    await server.sql("update app.former_batches set opened_at = now() - interval '31 days' where id = $1", [id]);
    await run();
    expect(await server.sql("select 1 from app.files where id = $1", [file])).toEqual([]);
    await server.sql("update app.former_batches set changed_at = now() - interval '91 days' where id = $1", [id]);
    await server.sql("update app.former_records set answer_by = now() - interval '91 days' where batch_id = $1", [id]);
    await run();
    expect(await server.sql("select buyer_email from app.former_orders where batch_id = $1", [id])).toEqual([{ buyer_email: null }]);
    expect(await server.sql("select email from app.former_records where batch_id = $1", [id])).toEqual([{ email: null }]);
    expect((await ordersOf(id))[0]).toMatchObject({ buyer: null, acceptance: "expired", paidCents: 63_000 });
  });

  it("is in a person's copy, and goes with their account", async () => {
    const [student, other] = [await buyer(), await buyer()];
    const { id, orders } = await opened([{ email: student.email }, { email: other.email }]);
    const copy = JSON.stringify(await server.sql("select app.copy_of_former_orders($1) as copy", [student.id]));
    expect(copy).toContain(orders[0]!.number);
    expect(copy).not.toContain(orders[1]!.number);
    await server.sql("select app.erase_person($1)", [student.id]);
    expect((await ordersOf(id)).map(({ buyer: shown, acceptance }) => [shown !== null, acceptance])).toEqual([[false, "expired"], [true, "waiting"]]);
  });
});

describe("reading the shop itself", () => {
  const money = (amount: string) => ({ shopMoney: { amount, currencyCode: "HKD" } });
  const node = (id: number, email: string) => ({
    legacyResourceId: String(id), name: `#${id}`, processedAt: "2026-12-05T06:03:22Z", cancelledAt: null, test: false, email, note: null, displayFinancialStatus: "PAID", totalPriceSet: money("630.0"), totalRefundedSet: money("0.0"), transactions: [],
    lineItems: { pageInfo: { hasNextPage: false }, nodes: [{ name: "Course API", variantTitle: null, sku: "API", quantity: 1, product: { legacyResourceId: "71" }, variant: { legacyResourceId: "81" } }] },
  });
  /** Two pages. `fails` breaks the second one. */
  function shopWith(state: { fails: number | null; scope: string }) {
    const pages: (string | null)[] = [];
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((url, init) => {
      if (String(url).endsWith("/oauth/access_token")) return Promise.resolve(Response.json({ access_token: "made-up-token", scope: state.scope }));
      const { after } = (JSON.parse(init!.body as string) as { variables: { after: string | null } }).variables;
      pages.push(after);
      if (after && state.fails) return Promise.resolve(new Response(null, { status: state.fails, headers: { "Retry-After": "600" } }));
      const orders = { pageInfo: { hasNextPage: !after, endCursor: after ? null : "second" }, nodes: [after ? node(900_002, "api-2@example.invalid") : node(900_001, "api-1@example.invalid")] };
      return Promise.resolve(Response.json({ data: { orders } }, { headers: { "X-Shopify-API-Version": "2026-10" } }));
    }));
    return pages;
  }
  const all = "read_orders,read_all_orders,read_products,read_customers";
  const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
  const ask = (from: string) => admin.browser.send("POST /migration-batches", { source: "connection", from, to: today });
  const forget = () => server.sql("update app.former_shops set tried_at = now() - interval '1 hour'");

  it("reads page after page, waits as long as the shop says, and knows the orders of a file", async () => {
    const state = { fails: 429 as number | null, scope: all };
    const pages = shopWith(state);
    await forget();
    expect(await overview()).toMatchObject({ connection: "ready", store: "made-up.myshopify.com", isRehearsal: true, invitationDays: 30 });
    const { id } = migrationBatchSchema.parse(await (await ask("2020-01-01")).json());
    await run();
    expect(await look(id)).toMatchObject({ source: "connection", state: "checking", fileName: null });
    const before = pages.length;
    // Not before the ten minutes are over.
    await server.sql("update app.former_batches set tried_at = tried_at - interval '9 minutes' where id = $1", [id]);
    await run();
    expect(pages).toHaveLength(before);
    state.fails = null;
    await server.sql("update app.former_batches set tried_at = tried_at - interval '2 minutes' where id = $1", [id]);
    await run();
    expect(await look(id)).toMatchObject({ state: "checked", found: { orders: 2 }, counts: { needsDecision: 2 } });
    expect(pages.filter((page) => page === null)).toHaveLength(1);
    expect((await ordersOf(id)).map(({ rows }) => rows)).toEqual([[], []]);
    expect(await match("API")).toMatchObject({ productId: "71", variantId: "81" });
    await act(id, "recheck");
    await act(id, "import");
    // The same order from the shop's file is the same order.
    const file = await add([{ id: "900001", email: "api-1@example.invalid", at: "2026-12-05 14:03:22 +0800", lines: [{ name: "Course API", sku: "API" }] }]);
    expect(file.counts).toMatchObject({ duplicate: 1, ready: 0 });
  });

  it("says that a key is limited or fails, and never uses one that can write", async () => {
    const state = { fails: null, scope: "read_orders,read_products" };
    const pages = shopWith(state);
    await forget();
    expect(await overview()).toMatchObject({ connection: "limited" });
    expect(await refusal(ask("2020-01-01"))).toBe("ACTION_FORBIDDEN");
    expect((await ask(today)).status).toBe(201);
    await run();
    const seen = pages.length;
    state.scope = `${all},write_orders`;
    await forget();
    expect(await overview()).toMatchObject({ connection: "failing" });
    expect(await refusal(ask(today))).toBe("PROVIDER_UNAVAILABLE");
    expect(pages).toHaveLength(seen);
  });
});

describe("products", () => {
  it("refuses a course with batches, one that is nowhere, and an old version", async () => {
    const { sku, orders } = own([{ email: "product@example.invalid" }]);
    await add(orders);
    const { id, version } = await productOf(sku);
    const save = (changes: object) => admin.browser.send("PUT /migration-products/[id]", { state: "matched", version, courseId: essay, access: { start: "opened", days: 5 }, ...changes }, { id });
    const withBatches = await publicCourse(server);
    await publicBatch(server, withBatches);
    expect(await refusal(save({ courseId: withBatches }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(save({ courseId: crypto.randomUUID() }))).toBe("VALIDATION_FAILED, courseId INVALID_FORMAT");
    expect(await refusal(save({ version: version + 1 }))).toBe("CONFLICT");
    expect(migrationProductSchema.parse(await (await save({})).json())).toMatchObject({ state: "matched", course: { id: essay }, access: { start: "opened", days: 5 }, decidedBy: expect.any(String) as string });
    const { version: now } = await productOf(sku);
    const ignored = await admin.browser.send("PUT /migration-products/[id]", { state: "ignored", version: now, reason }, { id });
    expect(migrationProductSchema.parse(await ignored.json())).toMatchObject({ state: "ignored", course: null, access: null });
    expect(await addStudent(server)).toBeTruthy();
  });
});
