import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  casesOverviewResponseSchema, escalationSchema, escalationsResponseSchema, replyTemplateSchema, replyTemplatesResponseSchema, supportOptionsSchema, supportReportSchema,
  supportStaffResponseSchema, ticketCaseSchema, type TicketCase,
} from "../../src/contracts/support-desk";
import { managedTicketSchema, ticketSchema } from "../../src/contracts/tickets";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { publicCourse } from "./order-records";
import { read, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let student: Browser;
let person: string;
let support: Staff;
let second: Staff;
let admin: Staff;
let finance: Staff;
let tutor: Staff;
/** Works in Support and studies here too. */
let both: Staff;

beforeAll(async () => {
  server = await startServer();
  student = await registerFully(server, "case-student@example.invalid");
  person = await idOf(server, "case-student@example.invalid");
  [support, second, admin, finance, tutor, both] = [
    await staffMember(server, "case-support@example.invalid", "support"), await staffMember(server, "case-second@example.invalid", "support"),
    await staffMember(server, "case-admin@example.invalid", "admin"), await staffMember(server, "case-finance@example.invalid", "finance", "marketing"),
    await staffMember(server, "case-tutor@example.invalid", "tutor"), await staffMember(server, "case-both@example.invalid", "support"),
  ];
  await server.sql("insert into app.workspace_access (person_id, workspace) values ($1, 'student')", [both.id]);
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await server.sql("delete from app.tickets");
  await server.sql("update app.site_settings set holidays = '{}'");
});

const open = (browser = student, topic = "refund") => read(ticketSchema, browser, "POST /tickets", { topic, subject: "Paid twice", message: "Please help me", orderId: null });
const caseOf = ({ browser }: { browser: Browser }, id: string) => read(ticketCaseSchema, browser, "GET /managed-tickets/[id]/case", undefined, { parts: { id } });
const send = (who: { browser: Browser }, id: string, body: object, version: number, key?: string) =>
  who.browser.send("POST /managed-tickets/[id]/case/actions", { version, ...body }, { parts: { id }, key });
async function act(who: Staff, id: string, body: object): Promise<TicketCase> {
  const response = await send(who, id, body, (await caseOf(admin, id)).version);
  expect(response.status, await response.clone().text()).toBe(200);
  return ticketCaseSchema.parse(await response.json());
}
const ticketOf = ({ browser }: Staff, id: string) => read(managedTicketSchema, browser, "GET /managed-tickets/[id]", undefined, { id });
const reply = async (who: Staff, id: string) => expect((await who.browser.send("POST /managed-tickets/[id]/messages", { kind: "reply", message: "Done" }, { id })).status).toBe(200);
const cases = async ({ browser }: Staff, query = "") => (await read(casesOverviewResponseSchema, browser, "GET /managed-cases", undefined, { query })).items;
const asked = async ({ browser }: { browser: Browser }, query = "") => (await read(escalationsResponseSchema, browser, "GET /escalations", undefined, { query })).items;
const after = async (from: string, minutes: number) =>
  (await server.sql<{ at: string }>("select app.iso(app.after_open_minutes($1, $2)) as at", [`${from}+08:00`, minutes]))[0]!.at;

describe("opening hours", () => {
  it("count weekdays that are not holidays", async () => {
    // Friday, 4 December 2026.
    expect(await after("2026-12-04T17:00", 120)).toBe("2026-12-07T03:00:00.000Z");
    expect(await after("2026-12-04T10:00", 480)).toBe("2026-12-04T10:00:00.000Z");
    expect(await after("2026-12-05T12:00", 1)).toBe("2026-12-07T02:01:00.000Z");
    await server.sql("update app.site_settings set holidays = '{2026-12-07}'");
    expect(await after("2026-12-04T17:00", 120)).toBe("2026-12-08T03:00:00.000Z");
    expect(await server.sql("select app.open_minutes('2026-12-04T17:30+08:00', '2026-12-08T10:15+08:00') as minutes")).toEqual([{ minutes: 45 }]);
  });

  it("are told to anyone", async () => {
    const options = await read(supportOptionsSchema, new Browser(), "GET /support-options");
    expect(options).toMatchObject({ hours: { from: "10:00", to: "18:00" } });
    expect(options.isOpenNow).toBe(options.opensAt === null);
    if (options.opensAt) expect(Date.parse(options.opensAt)).toBeGreaterThan(Date.now());
  });
});

describe("a case", () => {
  it("starts with a queue and a time, and only Support reads it", async () => {
    const { id } = await open();
    expect(await caseOf(support, id)).toMatchObject({ ticketId: id, version: 1, queue: "payments", priority: "normal", answerBy: expect.any(String), assignee: null, escalation: null, feedback: null, canAssign: true, canEscalate: false });
    for (const browser of [student, finance.browser, tutor.browser]) {
      expect(await refusal(browser.send("GET /managed-tickets/[id]/case", undefined, { parts: { id } }))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("GET /managed-cases"))).toBe("FORBIDDEN");
      expect(await refusal(send({ browser }, id, { action: "takeBack" }, 1))).toBe("FORBIDDEN");
    }
  });

  it("is sorted and listed, the urgent ones first, and shares its version with the ticket", async () => {
    const [first, next] = [await open(), await open(student, "access")];
    const before = await caseOf(support, next.id);
    const sorted = await act(support, next.id, { action: "sort", queue: "technical", priority: "urgent" });
    expect(sorted).toMatchObject({ version: 2, queue: "technical", priority: "urgent" });
    expect(Date.parse(sorted.answerBy!)).toBeLessThan(Date.parse(before.answerBy!));
    expect((await cases(support)).map(({ ticketId }) => ticketId)).toEqual([next.id, first.id]);
    expect(await cases(support, "?queue=technical")).toMatchObject([{ ticketId: next.id, subject: "Paid twice", isLate: false, isEscalated: false }]);
    const page = await read(casesOverviewResponseSchema, support.browser, "GET /managed-cases", undefined, { query: "?limit=1" });
    expect(await cases(support, `?limit=1&cursor=${page.nextCursor}`)).toMatchObject([{ ticketId: first.id }]);

    expect(await refusal(support.browser.send("POST /managed-tickets/[id]/actions", { action: "take", version: 1 }, { id: next.id }))).toBe("CONFLICT");
    expect(await refusal(send(support, next.id, { action: "assign", personId: support.id }, 1))).toBe("CONFLICT");
    const together = await Promise.all([support, second].map((who) => send(who, next.id, { action: "assign", personId: who.id }, 2)));
    expect(together.map(({ status }) => status).sort()).toEqual([200, 409]);

    await server.sql("update app.ticket_cases set answer_by = now() - interval '1 minute' where ticket_id = $1", [first.id]);
    expect(await cases(support, "?isLate=true")).toMatchObject([{ ticketId: first.id, isLate: true }]);
    await act(support, first.id, { action: "assign", personId: support.id });
    await reply(support, first.id);
    expect(await caseOf(support, first.id)).toMatchObject({ answerBy: null });
    expect(await cases(support, "?isLate=true")).toEqual([]);
  });

  it("goes from one colleague to another, who alone then sees the student, and both see it in the history", async () => {
    const { id } = await open();
    const key = "7f6f3b1e-3f9c-4b07-9d0f-2a4c3a1f6f10";
    const taking = { action: "assign", personId: support.id };
    for (let i = 0; i < 2; i += 1) expect((await send(support, id, taking, 1, key)).status).toBe(200);
    expect((await caseOf(support, id)).version).toBe(2);
    expect((await ticketOf(support, id)).context).not.toBeNull();
    expect(await act(second, id, { action: "assign", personId: second.id })).toMatchObject({ assignee: { personId: second.id }, canEscalate: true });
    const [old, now] = [await ticketOf(support, id), await ticketOf(second, id)];
    expect([old.context, old.canReply, now.canReply]).toEqual([null, false, true]);
    expect(now.context?.student.email).toBe("case-student@example.invalid");
    expect(old.messages.filter(({ from }) => from === "note")).toHaveLength(2);
    // The student sees none of it.
    expect((await read(ticketSchema, student, "GET /tickets/[id]", undefined, { id })).messages).toHaveLength(1);
    for (const nobody of [finance.id, person]) expect(await refusal(send(second, id, { action: "assign", personId: nobody }, 3))).toBe("VALIDATION_FAILED, personId INVALID_FORMAT");
    expect(await read(supportStaffResponseSchema, support.browser, "GET /support-staff")).toMatchObject({ items: expect.arrayContaining([{ personId: second.id, name: expect.any(String), openTickets: 1 }]) });
    expect(await server.sql("select action from app.audit_events where record_id = $1", [id])).toEqual([{ action: "ticket.assigned" }, { action: "ticket.assigned" }]);
  });

  it("is nobody's own", async () => {
    const { id } = await open(both.browser);
    expect(await caseOf(both, id)).toMatchObject({ canAssign: false, canEscalate: false });
    expect(await refusal(send(both, id, { action: "assign", personId: support.id }, 1))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(send(support, id, { action: "assign", personId: both.id }, 1))).toBe("VALIDATION_FAILED, personId INVALID_FORMAT");
  });
});

describe("a question to someone else", () => {
  it("shows them only the question, and the answer comes back as a note", async () => {
    const { id } = await open();
    const course = await publicCourse(server);
    const ask = { action: "escalate", to: "finance", courseId: null, question: "Was it paid twice?" };
    expect(await refusal(send(support, id, ask, 1))).toBe("ACTION_FORBIDDEN");
    await act(support, id, { action: "assign", personId: support.id });
    expect(await refusal(send(support, id, { ...ask, to: "tutor" }, 2))).toBe("VALIDATION_FAILED, courseId REQUIRED");
    expect(await refusal(send(support, id, { ...ask, courseId: course }, 2))).toBe("VALIDATION_FAILED, courseId INVALID_FORMAT");
    expect(await act(support, id, ask)).toMatchObject({ escalation: { state: "waiting", to: "finance" }, canEscalate: false });
    expect(await refusal(send(support, id, ask, 3))).toBe("ACTION_FORBIDDEN");
    expect(await cases(support, "?isEscalated=true")).toHaveLength(1);

    const [question] = await asked(finance);
    expect(question).toMatchObject({ question: "Was it paid twice?", state: "waiting", order: null, course: null });
    expect(await asked(tutor)).toEqual([]);
    for (const browser of [student, support.browser]) expect(await refusal(browser.send("GET /escalations"))).toBe("FORBIDDEN");
    const answer = ({ browser }: Staff, version = 1, key?: string) => browser.send("POST /escalations/[id]/answer", { version, answer: "Yes, one is refunded" }, { parts: { id: question!.id }, key });
    expect(await refusal(answer(tutor))).toBe("NOT_FOUND");
    expect(await refusal(answer(finance, 2))).toBe("CONFLICT");
    const key = "e2b0a0c5-8f0a-49cf-8d5a-1a4f3b0b7f11";
    for (let i = 0; i < 2; i += 1) expect(escalationSchema.parse(await (await answer(finance, 1, key)).json())).toMatchObject({ state: "answered", version: 2 });
    expect(await refusal(answer(admin, 2))).toBe("ACTION_FORBIDDEN");
    expect(await caseOf(support, id)).toMatchObject({ version: 4, escalation: { answer: "Yes, one is refunded" }, canEscalate: true });
    expect((await ticketOf(support, id)).messages.at(-1)).toMatchObject({ from: "note", text: expect.stringContaining("Yes, one is refunded") });
    expect((await read(ticketSchema, student, "GET /tickets/[id]", undefined, { id })).messages).toHaveLength(1);
  });

  it("goes to the tutor of the course, and ends when it is taken back or the ticket is closed", async () => {
    const { id } = await open();
    const course = await publicCourse(server);
    await act(support, id, { action: "assign", personId: support.id });
    const ask = { action: "escalate", to: "tutor", courseId: course, question: "Is lesson 2 ready?" };
    await act(support, id, ask);
    expect(await asked(tutor)).toEqual([]);
    await server.sql("update app.courses set owner_id = $1 where id = $2", [tutor.id, course]);
    expect(await asked(tutor)).toMatchObject([{ course: { id: course }, order: null }]);
    expect(await act(support, id, { action: "takeBack" })).toMatchObject({ escalation: null, canEscalate: true });
    expect(await asked(tutor)).toEqual([]);
    expect(await refusal(send(support, id, { action: "takeBack" }, 4))).toBe("ACTION_FORBIDDEN");
    await act(support, id, ask);
    expect((await student.send("POST /tickets/[id]/close", undefined, { id })).status).toBe(200);
    expect(await asked(tutor)).toEqual([]);
    expect(await caseOf(support, id)).toMatchObject({ canAssign: false });
  });
});

describe("the rating", () => {
  it("is the student's, after an answer, for 14 days", async () => {
    const { id } = await open();
    const rate = (browser: Browser, stars = 5) => browser.send("PUT /tickets/[id]/feedback", { stars, comment: null }, { parts: { id } });
    expect(await refusal(rate(student))).toBe("ACTION_FORBIDDEN");
    await act(support, id, { action: "assign", personId: support.id });
    await reply(support, id);
    expect(await refusal(rate(both.browser))).toBe("NOT_FOUND");
    expect(await refusal(rate(support.browser))).toBe("ACTION_FORBIDDEN");
    for (const stars of [5, 4]) expect((await rate(student, stars)).status).toBe(204);
    expect(await caseOf(support, id)).toMatchObject({ feedback: { stars: 4, comment: null } });
    expect((await read(ticketSchema, student, "GET /tickets/[id]", undefined, { id })).feedback).toEqual({ stars: 4, comment: null });
    await server.sql("update app.ticket_cases set rated_at = now() - interval '15 days'");
    expect(await refusal(rate(student, 1))).toBe("ACTION_FORBIDDEN");
  });
});

describe("texts to start from", () => {
  it("are kept by Support, with an old version refused", async () => {
    const content = { name: "Refund time", queue: "payments", text: { en: "It takes 7 days.", "zh-HK": "需時七天。" } };
    const made = await read(replyTemplateSchema, support.browser, "POST /reply-templates", content);
    expect(made).toMatchObject({ ...content, version: 1, archived: false });
    const save = ({ browser }: Staff) => browser.send("PUT /reply-templates/[id]", { ...content, version: 1, archived: true }, { id: made.id });
    expect(replyTemplateSchema.parse(await (await save(second)).json())).toMatchObject({ version: 2, archived: true });
    expect(await refusal(save(support))).toBe("CONFLICT");
    expect(await refusal(save(finance))).toBe("FORBIDDEN");
    expect((await read(replyTemplatesResponseSchema, admin.browser, "GET /reply-templates")).items).toHaveLength(1);
  });
});

describe("the report", () => {
  it("counts what happened, in opening hours", async () => {
    const [one, two] = [await open(), await open(student, "access")];
    await server.sql("alter table app.tickets disable trigger user");
    await server.sql("update app.tickets set created_at = '2026-12-04T09:00+08:00'");
    await server.sql("alter table app.tickets enable trigger user");
    await server.sql("update app.ticket_cases set answer_by = '2026-12-04T18:00+08:00'");
    await server.sql("update app.ticket_cases set first_answered_at = '2026-12-07T10:30+08:00' where ticket_id = $1", [one.id]);
    await server.sql("insert into app.ticket_events (ticket_id, kind, at) values ($1, 'closed', '2026-12-07T11:00+08:00')", [one.id]);
    await server.sql("update app.tickets set state = 'closed' where id = $1", [one.id]);
    const report = ({ browser }: { browser: Browser }, query = "?from=2026-12-01&to=2026-12-10") => browser.send("GET /support-report", undefined, { query });
    expect(supportReportSchema.parse(await (await report(admin)).json())).toMatchObject({
      from: "2026-12-01", opened: 2, closed: 1, reopened: 0, waiting: 1, late: 1, firstAnswerMinutes: 510, closingMinutes: 540, answeredInTime: { state: "insufficient", of: 2, needed: 10 },
      stars: { average: null, count: 0 }, queues: [{ queue: "general", opened: 0 }, { queue: "payments", opened: 1, waiting: 0 }, { queue: "access", waiting: 1 }, {}, {}],
    });
    expect(two.id).not.toBe(one.id);
    // Marketing may see figures, and not these.
    expect(await refusal(report(finance))).toBe("FORBIDDEN");
    expect(await refusal(report(support, "?from=2026-12-10&to=2026-12-01"))).toBe("VALIDATION_FAILED, to INVALID_FORMAT");
  });
});
