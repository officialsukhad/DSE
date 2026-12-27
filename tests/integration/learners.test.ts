import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { notificationsResponseSchema, ownedCoursesResponseSchema } from "../../src/contracts/commerce";
import { accessChangeResponseSchema, accessPreviewSchema, enrolmentsResponseSchema, learnerSchema, learnersResponseSchema, type AccessPreview, type Learner } from "../../src/contracts/operations";
import { managedTicketSchema, ticketSchema } from "../../src/contracts/tickets";
import { waitForCode } from "../support/simulated-messages";
import { codesTo, password, registerFully, startServer, type Browser, type TestServer } from "./browser";
import { giveCourse } from "./learning-records";
import { publicCourse } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let support: Staff;
let finance: Staff;
let course: string;
let people: { browser: Browser; id: string; email: string }[];
const at = { query: "?locale=en" };

beforeAll(async () => {
  server = await startServer();
  [admin, support, finance] = [
    await staffMember(server, "learners-admin@example.invalid", "admin"), await staffMember(server, "learners-support@example.invalid", "support"),
    await staffMember(server, "learners-finance@example.invalid", "finance"),
  ];
  course = await publicCourse(server);
  people = [];
  for (const name of ["one", "two", "three", "four"]) {
    const email = `learner-${name}@example.invalid`;
    people.push({ browser: await registerFully(server, email), id: "", email });
    people.at(-1)!.id = await idOf(server, email);
  }
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000 + 8 * 3_600_000).toISOString().slice(0, 10);
const look = (id: string, { browser }: { browser: Browser } = admin) => read(learnerSchema, browser, "GET /learners/[id]", undefined, { id });
const find = async (q: string, staff = admin) => (await read(learnersResponseSchema, staff.browser, "GET /learners", undefined, { query: `?q=${encodeURIComponent(q)}` })).items;
const act = ({ id, version }: Pick<Learner, "id" | "version">, action: string, staff = admin) =>
  staff.browser.send("POST /learners/[id]/actions", { action, version, reason: "Made up" }, { parts: { id } });
const askPreview = (learnerIds: string[], change: object, staff = admin) => staff.browser.send("POST /access-changes/previews", { learnerIds, change });
const preview = async (learnerIds: string[], change: object) => {
  const reply = await askPreview(learnerIds, change);
  expect(reply.status, await reply.clone().text()).toBe(201);
  return accessPreviewSchema.parse(await reply.json());
};
const send = ({ id }: Pick<AccessPreview, "id">, staff = admin) => staff.browser.send("POST /access-changes", { previewId: id, reason: "Made up" });
const change = async (learnerIds: string[], what: object) => accessChangeResponseSchema.parse(await (await send(await preview(learnerIds, what))).json()).changed;
const mine = async ({ browser }: { browser: Browser }) => (await read(ownedCoursesResponseSchema, browser, "GET /my-courses", undefined, at)).items;

describe("finding a student", () => {
  it("works by name, email and order number, and records who looked, not what was typed", async () => {
    const [one] = people;
    const { lineIds } = await giveCourse(server, one!.id, course);
    const [order] = await server.sql<{ number: string }>("select number from app.orders where id = (select order_id from app.order_lines where id = $1)", [lineIds[0]]);
    expect((await find(one!.email)).map(({ id }) => id)).toEqual([one!.id]);
    expect((await find(order!.number.toLowerCase())).map(({ id }) => id)).toEqual([one!.id]);
    expect((await find("100%_nobody"))).toEqual([]);
    const learner = await look(one!.id);
    expect(learner).toMatchObject({ email: one!.email, state: "active", courses: 1, devices: 1, version: 1, actions: ["changeAccess", "resetDevices", "block", "addNote"] });
    expect(learner.access).toMatchObject([{ course: { id: course }, state: "active", source: "order", order: { number: order!.number }, canChange: true }]);
    const seen = await server.sql<{ action: string; reason: string | null }>("select action, reason, record_number from app.audit_events where action like 'account.learner%' order by id");
    expect(seen.map(({ action }) => action)).toContain("account.learnersSearched");
    expect(seen.at(-1)).toMatchObject({ action: "account.learnerOpened" });
    expect(JSON.stringify(seen)).not.toContain("example.invalid");
  });

  it("shows Support only students of tickets they have taken, and nobody else anything", async () => {
    const [one, two] = people;
    expect(await find("learner", support)).toEqual([]);
    expect(await refusal(support.browser.send("GET /learners/[id]", undefined, { id: two!.id }))).toBe("NOT_FOUND");
    const ticket = await read(ticketSchema, two!.browser, "POST /tickets", { topic: "other", subject: "Help", message: "Please", orderId: null });
    const managed = await read(managedTicketSchema, support.browser, "GET /managed-tickets/[id]", undefined, { id: ticket.id });
    await read(managedTicketSchema, support.browser, "POST /managed-tickets/[id]/actions", { action: "take", version: managed.version }, { id: ticket.id });
    expect((await find("learner", support)).map(({ id }) => id)).toEqual([two!.id]);
    expect(await look(two!.id, support)).toMatchObject({ mayBeSameAs: [], actions: ["addNote"], openTickets: 1 });
    expect(await refusal(support.browser.send("GET /learners/[id]", undefined, { id: one!.id }))).toBe("NOT_FOUND");
    expect(await refusal(act(await look(two!.id), "block", support))).toBe("FORBIDDEN");
    expect(await refusal(support.browser.send("GET /enrolments"))).toBe("FORBIDDEN");
    for (const browser of [one!.browser, finance.browser]) expect(await refusal(browser.send("GET /learners"))).toBe("FORBIDDEN");
    // Staff are not learners.
    expect(await refusal(admin.browser.send("GET /learners/[id]", undefined, { id: finance.id }))).toBe("NOT_FOUND");
  });

  it("keeps notes, and names accounts that may be the same", async () => {
    const [one, two, three] = people;
    const key = randomUUID();
    const note = () => admin.browser.send("POST /learners/[id]/notes", { text: "Called about a book" }, { parts: { id: one!.id }, key });
    expect((await Promise.all([note(), note()])).map(({ status }) => status)).toEqual([201, 201]);
    expect((await look(one!.id)).notes).toMatchObject([{ text: "Called about a book" }]);
    await server.sql("update app.phones set number = '+85260000001' where person_id = any ($1)", [[one!.id, three!.id]]);
    await server.sql("update app.phones set number = '+85260000002' where person_id = $1", [two!.id]);
    expect((await look(one!.id)).mayBeSameAs.map(({ id }) => id)).toEqual([three!.id]);
    expect(JSON.stringify(await look(one!.id))).not.toContain("60000001");
  });
});

describe("blocking", () => {
  it("signs the student out everywhere and keeps them out until it ends", async () => {
    const [, , , four] = people;
    const learner = await look(four!.id);
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 hour', second_step_confirmed_at = now() - interval '1 hour'");
    expect(await refusal(act(learner, "block"))).toMatch(/PASSWORD_REQUIRED|SECOND_STEP_REQUIRED/u);
    await refreshProof(server);
    expect((await act(learner, "block")).status).toBe(200);
    expect(await refusal(four!.browser.send("GET /account"))).toBe("UNAUTHENTICATED");
    const signIn = () => four!.browser.send("POST /auth/sign-in", { email: four!.email, password });
    expect(await refusal(signIn())).toBe("SIGN_IN_FAILED");
    expect(await server.sql("select from identity.sessions where user_id = $1", [four!.id])).toEqual([]);
    expect(await refusal(act(learner, "unblock"))).toBe("CONFLICT");
    const blocked = await look(four!.id);
    expect(blocked).toMatchObject({ state: "blocked", devices: 0, actions: ["changeAccess", "resetDevices", "unblock", "addNote"] });
    expect((await preview([four!.id], { change: "grant", courseId: course, endsOn: inDays(30) })).skipped).toMatchObject([{ why: "blocked" }]);
    expect((await act(blocked, "unblock")).status).toBe(200);
    expect((await signIn()).status).toBe(200);
    expect(await server.sql("select action, reason from app.audit_events where subject_id = $1 and action like 'account.%blocked' order by id", [four!.id])).toEqual([
      { action: "account.blocked", reason: "Made up" }, { action: "account.unblocked", reason: "Made up" },
    ]);
  });
});

describe("changing access", () => {
  /** What the notices about access say, the newest first. */
  const told = async ({ browser }: { browser: Browser }) =>
    (await read(notificationsResponseSchema, browser, "GET /notifications", undefined, { query: "?locale=en" })).items.flatMap(({ notice }) => (notice.kind === "accessChanged" ? [notice.change] : []));

  it("grants a course without an order, once for one preview", async () => {
    const [one, two, three] = people;
    const asked = await preview([one!.id, two!.id, three!.id, randomUUID()], { change: "grant", courseId: course, endsOn: inDays(30) });
    expect(asked.willChange.map(({ learnerId }) => learnerId).sort()).toEqual([two!.id, three!.id].sort());
    expect(asked.skipped.map(({ why }) => why).sort()).toEqual(["alreadyHasIt", "notFound"]);
    expect(await mine(two!)).toEqual([]);
    const replies = await Promise.all([send(asked), send(asked), send(asked)]);
    expect(await Promise.all(replies.map((reply) => reply.json()))).toEqual([{ changed: 2 }, { changed: 2 }, { changed: 2 }]);
    expect(await mine(two!)).toMatchObject([{ state: "active", batch: null }]);
    expect(await told(two!)).toEqual(["given"]);
    expect(await told(one!)).toEqual([]);
    expect(await server.sql("select from app.course_access where person_id = $1", [two!.id])).toHaveLength(1);
    expect(await server.sql("select from app.orders where person_id = $1", [two!.id])).toEqual([]);
    expect((await look(two!.id)).access).toMatchObject([{ source: "staff", order: null }]);
  });

  it("changes nobody when something changed since, or the preview is old or another's", async () => {
    const [, two, three] = people;
    const longer = { change: "extend", courseId: course, endsOn: inDays(60) };
    const old = await preview([two!.id, three!.id], longer);
    expect(await change([three!.id], { change: "end", courseId: course })).toBe(1);
    expect(await refusal(send(old))).toBe("CONFLICT");
    expect((await look(two!.id)).access[0]).toMatchObject({ version: 1 });
    const late = await preview([two!.id], longer);
    await server.sql("update app.access_previews set expires_at = now() - interval '1 second' where id = $1", [late.id]);
    expect(await refusal(send(late))).toBe("CONFLICT");
    const another = await staffMember(server, "learners-admin-2@example.invalid", "admin");
    expect(await refusal(send(await preview([two!.id], longer), another))).toBe("NOT_FOUND");
    expect(await refusal(askPreview([two!.id], longer, support))).toBe("FORBIDDEN");
    // Two at once: one extends, and the other finds that it changed.
    const [a, b] = [await preview([two!.id], longer), await preview([two!.id], { ...longer, endsOn: inDays(90) })];
    expect((await Promise.all([send(a), send(b)])).map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await preview([two!.id], { ...longer, endsOn: inDays(5) })).skipped).toMatchObject([{ why: "earlierEnd" }]);
    expect((await preview([three!.id], { change: "end", courseId: course })).skipped).toMatchObject([{ why: "hasNone" }]);
  });

  it("moves what is left, and a refund of the order ends it wherever it is", async () => {
    const [one, , three, four] = people;
    const move = { change: "transfer", courseId: course, toLearnerId: three!.id };
    expect(await refusal(askPreview([one!.id, four!.id], move))).toMatch(/^VALIDATION_FAILED, learnerIds/u);
    const [before] = (await look(one!.id)).access;
    expect(await change([one!.id], move)).toBe(1);
    expect(await mine(one!)).toEqual([]);
    expect(await mine(three!)).toMatchObject([{ state: "active", endsAt: before!.endsAt }]);
    expect((await told(one!))[0]).toBe("ended");
    expect((await told(three!))[0]).toBe("given");
    expect((await look(one!.id)).access).toMatchObject([{ state: "ended", canChange: false }]);
    const [moved] = (await look(three!.id)).access.filter(({ state }) => state === "active");
    expect(moved).toMatchObject({ source: "transfer", order: { id: before!.order!.id } });
    expect(await change([three!.id], { change: "extend", courseId: course, endsOn: inDays(800) })).toBe(1);
    expect((await told(three!))[0]).toBe("extended");
    await server.sql("select app.end_access(id) from app.order_lines where order_id = $1", [before!.order!.id]);
    expect(await mine(three!)).toEqual([]);
    expect((await preview([three!.id], { change: "extend", courseId: course, endsOn: inDays(900) })).skipped).toMatchObject([{ why: "refunded" }]);
    expect(await change([three!.id], { change: "grant", courseId: course, endsOn: inDays(3) })).toBe(1);
  });

  it("lists who has which course", async () => {
    const all = (await read(enrolmentsResponseSchema, admin.browser, "GET /enrolments", undefined, { query: `?courseId=${course}` })).items;
    expect(all.length).toBeGreaterThan(3);
    const staff = (await read(enrolmentsResponseSchema, admin.browser, "GET /enrolments", undefined, { query: `?source=staff&state=active&endsBefore=${inDays(5)}` })).items;
    expect(staff).toMatchObject([{ learner: { id: people[2]!.id } }]);
  });
});

describe("a file with learners", () => {
  const take = (staff: Staff, changes: object = {}) => staff.browser.send("POST /exports", { kind: "learners", from: inDays(-5), to: inDays(0), courseId: null, reason: "Made up", ...changes });

  it("holds only what the person sees, runs nothing in a spreadsheet, and is recorded", async () => {
    await server.sql("update app.profiles set first_name = '=HYPERLINK(1)', last_name = 'A, \"B\"' where person_id = $1", [people[0]!.id]);
    const file = await take(admin);
    expect(file.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(file.headers.get("Cache-Control")).toBe("private, no-store");
    const text = await file.text();
    expect(text).toContain("'=HYPERLINK(1)");
    expect(text).not.toMatch(/(^|,)=/mu);
    expect(text.trim().split("\r\n")).toHaveLength(5);
    expect((await (await take(support)).text()).trim().split("\r\n")).toHaveLength(2);
    expect(await refusal(take(support, { kind: "enrolments" }))).toBe("FORBIDDEN");
    expect(await refusal(take(finance))).toBe("FORBIDDEN");
    expect((await (await take(finance, { kind: "orders" })).text()).split("\r\n")[0]).toContain("totalCents");
    expect(await refusal(take(admin, { from: inDays(0), to: inDays(-3) }))).toMatch(/^VALIDATION_FAILED, to/u);
    expect(await server.sql("select record_key, record_number, reason from app.audit_events where action = 'site.exported' order by id limit 1")).toEqual([{ record_key: "learners", record_number: 4, reason: "Made up" }]);
  });
});

it("starts no session for someone blocked who recovers the password", async () => {
  const email = "learner-recovers@example.invalid";
  const browser = await registerFully(server, email);
  const learner = await look(await idOf(server, email));
  await act(learner, "block");
  const sent = codesTo(server, email).length;
  const asked = await browser.send("POST /auth/recovery", { email, language: "en" });
  expect(asked.status).toBe(202);
  const { challengeId } = (await asked.json()) as { challengeId: string };
  const code = await waitForCode(server.messages, email, { after: sent });
  const done = await browser.send("POST /auth/recovery/confirm", { challengeId, code, newPassword: "made-up other password 8" });
  expect(done.status, await done.clone().text()).toBeLessThan(500);
  expect(await refusal(browser.send("GET /account"))).toBe("UNAUTHENTICATED");
});
