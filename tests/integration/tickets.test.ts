import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import { failedEmailsResponseSchema } from "../../src/contracts/commerce-staff";
import {
  managedTicketSchema,
  managedTicketsResponseSchema,
  parentContactViewSchema,
  ticketSchema,
  ticketsResponseSchema,
  type ManagedTicket,
  type TicketAction,
} from "../../src/contracts/tickets";
import { readSimulatedMessages } from "../support/simulated-messages";
import { Browser, logLines, registerFully, startServer, type TestServer } from "./browser";
import { paidOrder, publicCourse } from "./order-records";
import { read, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

const email = "ticket-student@example.invalid";
const secretNote = "This student sounds like a made-up person";
const parent = { name: "Made Up Parent", phone: "+85299999999" };
let server: TestServer;
let student: Browser;
let person: string;
let other: Browser;
let support: Staff;
let second: Staff;
let admin: Staff;
let finance: Staff;
/** Works in Support and studies here too. */
let both: Staff;

beforeAll(async () => {
  server = await startServer();
  [student, other] = [await registerFully(server, email), await registerFully(server, "ticket-other@example.invalid")];
  person = await idOf(server, email);
  support = await staffMember(server, "ticket-support@example.invalid", "support");
  second = await staffMember(server, "ticket-second@example.invalid", "support");
  admin = await staffMember(server, "ticket-admin@example.invalid", "admin");
  finance = await staffMember(server, "ticket-finance@example.invalid", "finance", "marketing");
  both = await staffMember(server, "ticket-both@example.invalid", "support");
  await server.sql("insert into app.workspace_access (person_id, workspace) values ($1, 'student')", [both.id]);
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await server.sql("delete from app.tickets");
  await server.sql("delete from app.notifications");
  await server.sql("delete from app.parent_contacts");
  await server.sql("delete from identity.attempts");
  await server.sql("delete from identity.sent_emails");
});

const asked = { topic: "access", subject: "Where is my course", message: "I cannot find it", orderId: null as string | null };
const open = (browser = student, changes: Partial<typeof asked> = {}, key?: string) =>
  read(ticketSchema, browser, "POST /tickets", { ...asked, ...changes }, { key });
const own = (id: string, browser = student) => read(ticketSchema, browser, "GET /tickets/[id]", undefined, { id });
const write = (id: string, message = "Here is more", browser = student) => browser.send("POST /tickets/[id]/messages", { message }, { id });
const close = (id: string, browser = student, key?: string) => browser.send("POST /tickets/[id]/close", undefined, { id, key });
const seen = ({ browser }: Staff, id: string) => read(managedTicketSchema, browser, "GET /managed-tickets/[id]", undefined, { id });
const list = ({ browser }: Staff, query = "") => read(managedTicketsResponseSchema, browser, "GET /managed-tickets", undefined, { query });

async function act(who: Staff, id: string, action: TicketAction, changes: { version?: number; key?: string } = {}) {
  const { version = (await seen(admin, id)).version, key } = changes;
  return who.browser.send("POST /managed-tickets/[id]/actions", { action, version }, { id, key });
}
async function done(who: Staff, id: string, action: TicketAction): Promise<ManagedTicket> {
  const response = await act(who, id, action);
  expect(response.ok ? "" : await response.clone().text()).toBe("");
  return managedTicketSchema.parse(await response.json());
}
const say = (who: Staff, id: string, kind: "reply" | "note", message: string, key?: string) =>
  who.browser.send("POST /managed-tickets/[id]/messages", { kind, message }, { id, key });
const look = (who: Staff, id: string, key?: string) => who.browser.send("POST /managed-tickets/[id]/parent-contact", undefined, { id, key });
const call = (who: Staff, id: string, key?: string) =>
  who.browser.send("POST /managed-tickets/[id]/parent-calls", { summary: secretNote }, { id, key });

/** Saved this many days ago. */
const saveParent = (days: number) =>
  server.sql("insert into app.parent_contacts (person_id, name, phone, changed_at) values ($1, $2, $3, now() - $4 * interval '1 day')", [
    person, parent.name, parent.phone, days,
  ]);
const audit = (id: string) =>
  server.sql<{ action: string; actor: string; subject: string }>(
    "select action, actor_id as actor, subject_id as subject from app.audit_events where record_id = $1 order by id", [id],
  );
const run = async () => (await import("../../src/server/jobs/run")).runJobs();
/** The reply to staff also starts the job, so that one may be the one that sends. */
const sentAll = () =>
  vi.waitFor(async () => expect(await server.sql("select id from app.outbox where done_at is null and set_aside_at is null")).toEqual([]), 5000);
/** What the student was sent about this ticket. */
const emails = (ticket: string) =>
  readSimulatedMessages(server.messages, email).filter((message) => "ticketId" in message && message.ticketId === ticket);
const notices = (browser: Browser) => read(notificationsResponseSchema, browser, "GET /notifications", undefined, { query: "?locale=en" });

describe("a student's ticket", () => {
  it("is opened once, answered, closed and opened again by writing", async () => {
    const key = randomUUID();
    const first = await open(student, {}, key);
    expect(first).toMatchObject({ subject: asked.subject, topic: "access", state: "open", order: null, messages: [{ from: "student", text: asked.message }] });
    expect(first.number).toMatch(/^T-[2-9A-Z]{8}$/);
    expect((await open(student, {}, key)).id).toBe(first.id);
    expect(await refusal(student.send("POST /tickets", { ...asked, subject: "Something else" }, { key }))).toBe("CONFLICT");

    await done(support, first.id, "take");
    expect((await say(support, first.id, "reply", "It is under My Courses")).status).toBe(200);
    expect(await own(first.id)).toMatchObject({ state: "answered", messages: [{ from: "student" }, { from: "support", text: "It is under My Courses" }] });

    const closing = randomUUID();
    expect(ticketSchema.parse(await (await close(first.id, student, closing)).json()).state).toBe("closed");
    expect((await close(first.id)).status).toBe(200);
    expect(ticketSchema.parse(await (await write(first.id)).json())).toMatchObject({ state: "open", messages: [{}, {}, { text: "Here is more" }] });
    // The browser sends the old request again. It must not close what was opened since.
    expect(ticketSchema.parse(await (await close(first.id, student, closing)).json()).state).toBe("open");
    // Whoever had taken it no longer sees whose it is.
    expect(await seen(support, first.id)).toMatchObject({ assignee: null, context: null, canReply: false, actions: ["take"] });
  });

  it("is about their own order, or none", async () => {
    const order = await paidOrder(server, person, [{ course: await publicCourse(server) }]);
    expect((await open(student, { orderId: order.id })).order).toEqual({ id: order.id, number: expect.stringMatching(/^DSE-/) as string });
    for (const orderId of [order.id, randomUUID()]) expect(await refusal(other.send("POST /tickets", { ...asked, orderId }))).toBe("NOT_FOUND");
  });

  it("is theirs alone", async () => {
    const { id } = await open();
    expect(await refusal(other.send("GET /tickets/[id]", undefined, { id }))).toBe("NOT_FOUND");
    expect(await refusal(write(id, "Not mine", other))).toBe("NOT_FOUND");
    expect(await refusal(close(id, other))).toBe("NOT_FOUND");
    expect(await read(ticketsResponseSchema, other, "GET /tickets")).toEqual({ items: [], nextCursor: null });
    expect(await refusal(support.browser.send("GET /tickets"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(new Browser().send("GET /tickets"))).toBe("UNAUTHENTICATED");
    expect((await own(id)).messages).toHaveLength(1);
  });

  it("lists those that changed last first, in pages", async () => {
    const ids = [];
    for (const subject of ["One", "Two", "Three"]) ids.push((await open(student, { subject })).id);
    await write(ids[0]!);
    const first = await read(ticketsResponseSchema, student, "GET /tickets", undefined, { query: "?limit=2" });
    const next = await read(ticketsResponseSchema, student, "GET /tickets", undefined, { query: `?limit=2&cursor=${first.nextCursor}` });
    expect([...first.items, ...next.items].map(({ id }) => id)).toEqual([ids[0], ids[2], ids[1]]);
    expect(next.nextCursor).toBeNull();
  });

  it("is limited to ten new ones an hour", async () => {
    for (let count = 0; count < 10; count += 1) await open();
    expect(await refusal(student.send("POST /tickets", asked))).toBe("RATE_LIMITED");
    await open(other);
  });
});

describe("a private note", () => {
  it("is in no reply to the student, no notification and no email, and changes nothing that they see", async () => {
    const { id } = await open();
    await done(support, id, "take");
    const before = await own(id);
    const noted = await read(managedTicketSchema, support.browser, "POST /managed-tickets/[id]/messages", { kind: "note", message: secretNote }, { id });
    expect(noted.messages.at(-1)).toMatchObject({ from: "note", text: secretNote, byName: "Tai Man Chan" });
    expect(noted).toMatchObject({ state: "open", updatedAt: before.updatedAt });
    await run();
    expect(await own(id)).toEqual(before);
    expect((await notices(student)).items).toEqual([]);
    expect(emails(id)).toEqual([]);

    for (const response of [
      await student.send("GET /tickets"),
      await student.send("GET /tickets/[id]", undefined, { id }),
      await write(id),
      await close(id),
      await student.send("GET /notifications", undefined, { query: "?locale=en" }),
    ]) {
      const text = await response.text();
      expect(text).not.toContain(secretNote);
      expect(text).not.toContain("note");
    }
  });

  it("cannot be read by a student in the database either, nor by staff about their own ticket", async () => {
    const { id } = await open(both.browser);
    await done(support, id, "take");
    await say(support, id, "note", secretNote);
    expect((await seen(second, id)).messages).toHaveLength(2);
    const mine = await seen(both, id);
    expect(mine.messages).toMatchObject([{ from: "student" }]);
    expect(JSON.stringify(mine)).not.toContain(secretNote);

    const pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
    try {
      await pool.query("select set_config('app.person_id', $1, false)", [both.id]);
      expect((await pool.query("select * from app.my_ticket_messages")).rows).toHaveLength(1);
      expect((await pool.query("select * from app.managed_ticket_messages where sender = 'note'")).rows).toEqual([]);
      for (const table of ["tickets", "ticket_messages", "coupons", "waitlist_openings"]) {
        await expect(pool.query(`select * from app.${table}`)).rejects.toMatchObject({ code: "42501" });
      }
    } finally {
      await pool.end();
    }
  });
});

describe("staff", () => {
  it("see whose ticket it is only after taking it, and only until it is closed", async () => {
    const buyer = "ticket-buyer@example.invalid";
    const browser = await registerFully(server, buyer);
    const buyerId = await idOf(server, buyer);
    const order = await paidOrder(server, buyerId, [{ course: await publicCourse(server), discount: 6_300 }]);
    const { id } = await open(browser, { orderId: order.id });
    for (const who of [support, second, admin]) {
      const text = JSON.stringify(await seen(who, id));
      for (const hidden of [buyer, "Tai Man", "DSE-", buyerId]) expect(text).not.toContain(hidden);
    }
    expect(await done(support, id, "take")).toMatchObject({
      version: 2,
      assignee: { name: "Tai Man Chan", isMe: true },
      canReply: true,
      actions: ["release", "close"],
      context: {
        student: { id: expect.any(String) as string, name: "Tai Man Chan", email: buyer },
        order: { state: "paid", totalCents: 56_700, refundedCents: 0, currency: "HKD", titles: [{ en: "Made up", "zh-HK": "虛構" }] },
        access: [{ title: { en: "Made up", "zh-HK": "虛構" }, state: "active" }],
      },
    });
    expect(await seen(second, id)).toMatchObject({ assignee: { isMe: false }, context: null, canReply: false, actions: [] });
    // A Super admin may only set it free. That shows them nothing.
    expect(await seen(admin, id)).toMatchObject({ context: null, canReply: false, actions: ["release"] });

    expect(await done(support, id, "close")).toMatchObject({ state: "closed", assignee: null, context: null, canReply: false, actions: ["reopen"] });
    expect(await done(second, id, "reopen")).toMatchObject({ state: "open", assignee: null, context: null, actions: ["take"] });
    expect(await done(second, id, "take")).toMatchObject({ context: { student: { email: buyer } } });
  });

  it("do nothing to a ticket that they have not taken", async () => {
    const { id } = await open();
    await saveParent(8);
    const refused = async (who: Staff) => {
      expect(await refusal(say(who, id, "reply", "Hello"))).toBe("ACTION_FORBIDDEN");
      expect(await refusal(say(who, id, "note", "Hello"))).toBe("ACTION_FORBIDDEN");
      expect(await refusal(look(who, id))).toBe("ACTION_FORBIDDEN");
      expect(await refusal(call(who, id))).toBe("ACTION_FORBIDDEN");
      expect(await refusal(act(who, id, "close"))).toBe("ACTION_FORBIDDEN");
    };
    await refused(support);
    await done(support, id, "take");
    await refused(second);
    await refused(admin);
    expect(await refusal(act(second, id, "take"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(act(second, id, "release"))).toBe("ACTION_FORBIDDEN");
    await done(admin, id, "release");
    await refused(support);
    expect((await own(id)).messages).toHaveLength(1);
    expect(await audit(id)).toEqual([]);
  });

  it("never handle their own", async () => {
    const { id } = await open(both.browser);
    expect(await seen(both, id)).toMatchObject({ actions: [], canReply: false, context: null });
    expect(await refusal(act(both, id, "take"))).toBe("ACTION_FORBIDDEN");
    await close(id, both.browser);
    expect(await refusal(act(both, id, "reopen"))).toBe("ACTION_FORBIDDEN");
  });

  it("without the permission get nothing", async () => {
    const { id } = await open();
    expect(await refusal(finance.browser.send("GET /managed-tickets"))).toBe("FORBIDDEN");
    expect(await refusal(student.send("GET /managed-tickets/[id]", undefined, { id }))).toBe("FORBIDDEN");
    expect(await refusal(act(finance, id, "take", { version: 1 }))).toBe("FORBIDDEN");
    expect(await refusal(look(finance, id))).toBe("FORBIDDEN");
    expect(await refusal(support.browser.send("GET /managed-tickets/[id]", undefined, { id: randomUUID() }))).toBe("NOT_FOUND");
    expect(await refusal(act(support, randomUUID(), "take", { version: 1 }))).toBe("NOT_FOUND");
  });

  it("lose a ticket with their access", async () => {
    const leaver = await staffMember(server, "ticket-leaver@example.invalid", "support", "content");
    const { id } = await open();
    await done(leaver, id, "take");
    await server.sql("delete from app.workspace_access where person_id = $1 and workspace = 'support'", [leaver.id]);
    expect(await refusal(leaver.browser.send("GET /managed-tickets/[id]", undefined, { id }))).toBe("FORBIDDEN");
    expect(await refusal(say(leaver, id, "reply", "Hello"))).toBe("FORBIDDEN");
    await done(admin, id, "release");
  });

  it("take turns: only one of ten who take it at once gets it", async () => {
    const { id } = await open();
    const replies = await Promise.all(Array.from({ length: 10 }, (_, index) => act(index % 2 ? support : second, id, "take", { version: 1 })));
    const codes = await Promise.all(replies.map(async (reply) => (reply.ok ? "taken" : refusal(reply))));
    expect(codes.filter((code) => code === "taken")).toHaveLength(1);
    expect(new Set(codes)).toEqual(new Set(["taken", "CONFLICT"]));
  });

  it("repeat a request without doing it twice", async () => {
    const { id } = await open();
    const [taking, replying] = [randomUUID(), randomUUID()];
    for (let count = 0; count < 2; count += 1) expect((await act(support, id, "take", { version: 1, key: taking })).status).toBe(200);
    for (let count = 0; count < 2; count += 1) expect((await say(support, id, "reply", "Once", replying)).status).toBe(200);
    expect(await seen(support, id)).toMatchObject({ version: 3, messages: [{}, { text: "Once" }] });
    await run();
    await run();
    await sentAll();
    expect(emails(id)).toHaveLength(1);
  });

  it("see the longest wait first, and find by state, topic, number and words", async () => {
    const one = await open(student, { subject: "Refund of algebra", topic: "refund" });
    const two = await open(other, { subject: "Payment failed", topic: "payment" });
    const three = await open(student, { subject: "Other thing", topic: "other" });
    // Writing more does not lose the place in the queue.
    await write(one.id);
    await done(support, two.id, "take");
    await say(support, two.id, "reply", "Please try again");
    const ids = async (query = "", who = support) => (await list(who, query)).items.map(({ id }) => id);
    expect(await ids()).toEqual([one.id, three.id, two.id]);
    expect(await ids("?state=answered")).toEqual([two.id]);
    expect(await ids("?topic=refund")).toEqual([one.id]);
    expect(await ids("?assigned=me")).toEqual([two.id]);
    expect(await ids("?assigned=me", second)).toEqual([]);
    expect(await ids("?assigned=nobody")).toEqual([one.id, three.id]);
    expect(await ids(`?q=${three.number.toLowerCase()}`)).toEqual([three.id]);
    expect(await ids("?q=ALGE")).toEqual([one.id]);
    // Nobody finds a student this way.
    expect(await ids(`?q=${encodeURIComponent(email)}`)).toEqual([]);
    expect(await ids("?q=__")).toEqual([]);
    const first = await list(support, "?limit=2");
    expect(await ids(`?limit=2&cursor=${first.nextCursor}`)).toEqual([two.id]);
  });
});

describe("an answer", () => {
  it("tells the student once, without its words", async () => {
    const { id, number } = await open();
    await done(support, id, "take");
    await say(support, id, "reply", "The words of the answer");
    await Promise.all([run(), run()]);
    await sentAll();
    const sent = emails(id);
    expect(sent).toMatchObject([{ kind: "ticketReply", ticketId: id, ticketNumber: number, language: "en" }]);
    expect(JSON.stringify(sent)).not.toContain("The words");
    const { items, unreadCount } = await notices(student);
    expect(unreadCount).toBe(1);
    expect(items).toMatchObject([{ isRead: false, notice: { kind: "ticketReply", ticketId: id, ticketNumber: number } }]);
    expect((await notices(other)).items).toEqual([]);
  });

  it("is listed for Super admins when its email could not be sent, without an order", async () => {
    const { id } = await open();
    await done(support, id, "take");
    await say(support, id, "reply", "The words of the answer");
    await sentAll();
    const [job] = await server.sql<{ id: string }>(
      `update app.outbox set done_at = null, set_aside_at = now(), attempts = 5, problem = 'cutShort'
       where notification_id = (select id from app.notifications where ticket_id = $1) returning id`,
      [id],
    );
    const { items } = await read(failedEmailsResponseSchema, admin.browser, "GET /failed-emails");
    expect(items).toMatchObject([{ id: job!.id, kind: "ticketReply", problem: "cutShort", order: null }]);
  });
});

describe("the parent contact", () => {
  it("is shown only when it is a week old, and every look is recorded", async () => {
    const { id } = await open();
    await done(support, id, "take");
    const view = async (key?: string) => parentContactViewSchema.parse(await (await look(support, id, key)).json());
    expect(await view()).toEqual({ state: "none" });
    await saveParent(6);
    const tooNew = await view();
    expect(tooNew.state).toBe("tooNew");
    expect(JSON.stringify(tooNew)).not.toMatch(/Parent|99999999/);
    await server.sql("update app.parent_contacts set changed_at = now() - interval '7 days'");
    const key = randomUUID();
    expect(await view(key)).toEqual({ state: "usable", ...parent });
    expect(await view(key)).toEqual({ state: "usable", ...parent });
    expect(await audit(id)).toEqual(Array.from({ length: 4 }, () => ({ action: "ticket.parentContactSeen", actor: support.id, subject: person })));

    // The same request after the ticket was closed shows nothing.
    await done(support, id, "close");
    expect(await refusal(look(support, id, key))).toBe("ACTION_FORBIDDEN");
    const [{ kept }] = await server.sql<{ kept: string }>("select jsonb_agg(to_jsonb(requests))::text as kept from app.publishing_requests requests") as [{ kept: string }];
    expect(kept).not.toContain("99999999");
    expect(logLines.join("\n")).not.toMatch(/99999999|Made Up Parent|made-up person/);
  });

  it("can be called, which leaves a private note and tells the student", async () => {
    const { id, number } = await open();
    await done(support, id, "take");
    expect(await refusal(call(support, id))).toBe("ACTION_FORBIDDEN");
    await saveParent(1);
    expect(await refusal(call(support, id))).toBe("ACTION_FORBIDDEN");
    await server.sql("update app.parent_contacts set changed_at = now() - interval '8 days'");
    const key = randomUUID();
    for (let count = 0; count < 2; count += 1) {
      const ticket = managedTicketSchema.parse(await (await call(support, id, key)).json());
      expect(ticket).toMatchObject({ state: "open", messages: [{ from: "student" }, { from: "note", text: secretNote }] });
    }
    await run();
    await sentAll();
    const sent = emails(id);
    expect(sent).toMatchObject([{ kind: "parentCall", ticketId: id, ticketNumber: number }]);
    expect(JSON.stringify(sent)).not.toMatch(/made-up person|Parent"|99999999/);
    expect((await own(id)).messages).toHaveLength(1);
    expect((await audit(id)).map(({ action }) => action)).toEqual(["ticket.parentCalled"]);
  });
});
