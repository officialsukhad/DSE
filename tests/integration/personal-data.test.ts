import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { codeChallengeSchema } from "../../src/contracts/identity";
import { attemptSchema, resultSchema } from "../../src/contracts/assessment";
import { communityProfileSchema, repliesResponseSchema, threadSchema } from "../../src/contracts/community";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import { managedTaskSchema, savedWorkSchema } from "../../src/contracts/marking";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { dataRequestSchema, dataRequestsResponseSchema, managedDataRequestSchema, managedDataRequestsResponseSchema, retentionResponseSchema, type DataRequest } from "../../src/contracts/requests";
import { accessPreviewSchema } from "../../src/contracts/operations";
import { managedTicketSchema, ticketSchema } from "../../src/contracts/tickets";
import { exampleTask } from "../support/learning-examples";
import { Browser, codesTo, kindsTo, password, registerFully, registration, startServer, type TestServer } from "./browser";
import { png, sendFile } from "./file-records";
import { addQuestion, addTest, addVideo, giveCourse, lessonsOf, publishWith, startCourse, takeCourse } from "./learning-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let support: Staff;
let tutor: Staff;
let course: ManagedCourse;
let taskId: string;
let testId: string;
let board: string;
let count = 0;
const query = "?locale=en";

interface Person { browser: Browser; id: string; email: string; word: string }
async function person(): Promise<Person> {
  const word = `zebra${++count}x`;
  const email = `${word}@example.invalid`;
  return { browser: await registerFully(server, email, { firstName: word, lastName: null } as never), id: await idOf(server, email), email, word };
}

beforeAll(async () => {
  server = await startServer();
  [admin, support, tutor] = [
    await staffMember(server, "privacy-admin@example.invalid", "admin"), await staffMember(server, "privacy-support@example.invalid", "support"), await staffMember(server, "privacy-tutor@example.invalid", "tutor"),
  ];
  const started = await startCourse(tutor, "privacy-course");
  const { id: videoId } = await addVideo(tutor, started.id);
  testId = (await addTest(tutor, started.id, [await addQuestion(tutor)])).id;
  const task = await read(managedTaskSchema, tutor.browser, "POST /managed-tasks", { courseId: started.id, content: { ...exampleTask.content, minutes: null } });
  taskId = task.id;
  await tutor.browser.send("POST /managed-tasks/[id]/actions", { action: "finish", version: task.version }, { id: taskId });
  course = await publishWith(tutor, admin, started, [{ kind: "video", id: videoId }, { kind: "test", id: testId, number: 1 }, { kind: "task", id: taskId, number: 1 }]);
  board = (await server.sql<{ id: string }>("select id from app.boards limit 1"))[0]!.id;
  await server.sql(`update app.content_versions set state = 'published', public_from = now(), content = jsonb_set(jsonb_set(content, '{body,en}', '"Be kind"'), '{body,zh-HK}', '"互相尊重"')
    where item_id = (select id from app.content_items where kind = 'pages' and slug = 'community')`);
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const run = async () => (await import("../../src/server/jobs/run")).runJobs();
const say = async (who: Person, kind: string, message = `Please, ${who.word}`): Promise<DataRequest> => read(dataRequestSchema, who.browser, "POST /data-requests", { kind, message });
const look = (id: string) => read(managedDataRequestSchema, admin.browser, "GET /managed-data-requests/[id]", undefined, { id });
async function act(id: string, action: string, changes: object = {}, key?: string) {
  const { version } = await look(id);
  return admin.browser.send("POST /managed-data-requests/[id]/actions", { action, version, answer: null, confirm: null, ...changes }, { id, key });
}
const mine = async (who: Person) => (await read(dataRequestsResponseSchema, who.browser, "GET /data-requests")).items;
const ok = async (response: Promise<Response>) => {
  const answer = await response;
  expect(answer.ok ? "" : `${answer.status} ${await answer.clone().text()}`).toBe("");
  return answer;
};

/** Leaves something of this person nearly everywhere, each time with their own word in it. */
async function live(who: Person, other: Person): Promise<{ line: string; fileId: string; postId: string; threadId: string; begunId: string }> {
  const { browser, word } = who;
  const { lineIds } = await giveCourse(server, who.id, course.id);
  await ok(browser.send("PUT /account/parent-contact", { name: `${word} parent`, phone: "+85291234567" }));
  await ok(browser.send("POST /notes", { id: randomUUID(), kind: "note", text: `${word} note`, colour: "yellow", folderId: null, place: { kind: "none" } }, { query }));
  await ok(browser.send("PUT /my-courses/[courseId]/lessons/[lessonId]/done", { isDone: true }, { parts: { courseId: course.id, lessonId: lessonsOf(course)[0]!.id } }));
  const attempt = await read(attemptSchema, browser, "POST /attempts", { from: "test", testId, extraPercent: 0 }, { query });
  await read(resultSchema, browser, "POST /attempts/[id]/submit", undefined, { id: attempt.id, query });
  const file = await sendFile(browser, { purpose: "studentWork", type: "image/png", bytes: png(word), name: `${word}.png` });
  const saved = savedWorkSchema.parse(await (await ok(browser.send("PUT /tasks/[id]/draft", { revision: 0, plan: `${word} plan`, paragraphs: [{ id: randomUUID(), text: `${word} essay` }], fileIds: [file.id] }, { id: taskId, query }))).json());
  await ok(browser.send("POST /tasks/[id]/submit", { revision: saved.revision }, { id: taskId, query }));
  for (const each of [who, other]) await browserProfile(each);
  const begun = await read(threadSchema, other.browser, "POST /community/threads", { id: randomUUID(), boardId: board, title: `${other.word} asks`, body: `${other.word} began`, tags: [] });
  await ok(browser.send("POST /community/threads/[id]/replies", { id: randomUUID(), parentId: null, body: `${word} reply` }, { id: begun.id }));
  await server.sql("alter table app.posts disable trigger fixed");
  await server.sql("update app.posts set created_at = created_at - interval '1 day'");
  await server.sql("alter table app.posts enable trigger fixed");
  const thread = await read(threadSchema, browser, "POST /community/threads", { id: randomUUID(), boardId: board, title: `${word} asks something`, body: `${word} post`, tags: [] });
  const [post] = await server.sql<{ id: string }>("select id from app.posts where author_id = $1 and thread_id = $2", [who.id, begun.id]);
  await ok(other.browser.send("POST /community/threads/[id]/replies", { id: randomUUID(), parentId: post!.id, body: `${other.word} answers` }, { id: begun.id }));
  const ticket = await read(ticketSchema, browser, "POST /tickets", { topic: "other", subject: `${word} subject`, message: `${word} ticket`, orderId: null });
  const { version } = await read(managedTicketSchema, support.browser, "GET /managed-tickets/[id]", undefined, { id: ticket.id });
  await ok(support.browser.send("POST /managed-tickets/[id]/actions", { action: "take", version }, { id: ticket.id }));
  await server.sql("insert into app.ticket_messages (ticket_id, sender, person_id, body) select id, 'support', $2, 'walrus answer' from app.tickets where id = $1", [ticket.id, support.id]);
  await ok(browser.send("POST /feedback", { id: randomUUID(), kind: "suggestion", about: { kind: "none" }, message: `${word} wish`, stars: null }));
  await server.sql("insert into app.learner_notes (person_id, author_id, text) values ($1, $2, $3)", [who.id, support.id, `About ${word}`]);
  await server.sql("insert into app.ai_conversations (id, person_id, place, title) values ($1, $2, '{}', $3)", [randomUUID(), who.id, { en: `${word} chat`, "zh-HK": `${word} chat` }]);
  return { line: lineIds[0]!, fileId: file.id, postId: post!.id, threadId: thread.id, begunId: begun.id };
}
const browserProfile = ({ browser, word }: Person) => read(communityProfileSchema, browser, "PUT /community/profile", { pseudonym: `Name ${word}`, acceptedVersion: 1 }).catch(() => undefined);
/** The tables that hold this text anywhere. */
async function tablesWith(text: string): Promise<string[]> {
  const tables = await server.sql<{ name: string }>("select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname in ('app', 'identity') order by 1");
  // One query for all of them, because each one opens a connection of its own.
  const looks = tables.map(({ name }) => `select '${name}' as name where exists (select from ${name} known where known::text ilike $1)`);
  return (await server.sql<{ name: string }>(looks.join(" union all "), [`%${text}%`])).map(({ name }) => name);
}

describe("a request about one's own data", () => {
  it("is open once for each kind, can be withdrawn, and is nobody else's", async () => {
    const [who, other] = [await person(), await person()];
    const key = randomUUID();
    const send = (sent = key, browser = who.browser) => browser.send("POST /data-requests", { kind: "copy", message: "All of it, please" }, { key: sent });
    const replies = await Promise.all([send(), send()]);
    expect(replies.map(({ status }) => status)).toEqual([201, 201]);
    const [first] = await mine(who);
    expect(first).toMatchObject({ kind: "copy", state: "open", canWithdraw: true, answer: null, copy: null, number: expect.stringMatching(/^DR-/) });
    expect(Date.parse(first!.answerBy) - Date.parse(first!.createdAt)).toBeGreaterThan(39 * 86_400_000);
    expect(await refusal(send(randomUUID()))).toBe("CONFLICT");
    expect((await say(who, "correction")).state).toBe("open");
    const withdraw = (browser: Browser) => browser.send("POST /data-requests/[id]/withdraw", undefined, { id: first!.id });
    expect(await refusal(withdraw(other.browser))).toBe("NOT_FOUND");
    for (let i = 0; i < 2; i += 1) expect(dataRequestSchema.parse(await (await withdraw(who.browser)).json()).state).toBe("withdrawn");
    expect((await send(randomUUID())).status).toBe(201);
    for (const browser of [support.browser, tutor.browser, who.browser]) {
      expect(await refusal(browser.send("GET /managed-data-requests"))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("GET /managed-data-requests/[id]", undefined, { id: first!.id }))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("POST /managed-data-requests/[id]/actions", { action: "take", version: 1, answer: null, confirm: null }, { id: first!.id }))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("GET /retention"))).toBe("FORBIDDEN");
    }
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 day' where user_id = $1", [who.id]);
    expect(await refusal(who.browser.send("POST /data-requests", { kind: "deletion", message: "x" }))).toBe("PASSWORD_REQUIRED");
    expect(await refusal(who.browser.send("POST /data-requests", { kind: "copy", message: "x", givesUpAccess: true }))).toMatch(/^VALIDATION_FAILED, givesUpAccess/u);
  });

  it("is refused only with an answer, and the person is told once", async () => {
    const who = await person();
    const { id } = await say(who, "correction");
    expect((await look(id)).actions).toEqual(["take"]);
    expect(await refusal(act(id, "refuse", { answer: "No" }))).toBe("ACTION_FORBIDDEN");
    await ok(act(id, "take"));
    expect(await refusal(act(id, "refuse"))).toBe("VALIDATION_FAILED, answer REQUIRED");
    const replies = await Promise.all([act(id, "refuse", { answer: "It is right already" }), act(id, "finish", { answer: "Done" })]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
    const { items } = await read(notificationsResponseSchema, who.browser, "GET /notifications", undefined, { query });
    expect(items.filter(({ notice }) => notice.kind === "dataRequestAnswered")).toHaveLength(1);
    expect((await read(managedDataRequestsResponseSchema, admin.browser, "GET /managed-data-requests", undefined, { query: "?kind=correction&limit=100" })).items.map((item) => item.id)).toContain(id);
  });
});

describe("a copy", () => {
  it("has everything of this person, nothing of another, and lasts 7 days", async () => {
    const [who, other] = [await person(), await person()];
    await live(who, other);
    const { id } = await say(who, "copy");
    await ok(act(id, "take"));
    await ok(act(id, "makeCopy"));
    await run();
    await expect.poll(async () => (await mine(who)).find((item) => item.id === id)).toMatchObject({ state: "done", copy: { readyAt: expect.any(String) } });
    const open = (browser: Browser) => browser.send("POST /data-requests/[id]/copy", undefined, { id });
    expect(await refusal(open(other.browser))).toBe("NOT_FOUND");
    expect(await refusal(open(admin.browser))).toBe("NOT_FOUND");
    const file = await ok(open(who.browser));
    expect([file.headers.get("Content-Disposition"), file.headers.get("Cache-Control")]).toEqual([expect.stringContaining("attachment"), "private, no-store"]);
    const text = await file.text();
    for (const piece of ["parent", "note", "plan", "essay", "asks something", "post", "reply", "subject", "ticket", "wish", "chat"]) expect(text).toContain(`${who.word} ${piece}`);
    expect(text).toContain(`${who.word}.png`);
    expect(text).toContain(who.email);
    // Neither the words nor the names of others, nor anything that opens an account.
    for (const never of [other.word, other.id, "walrus", support.id, admin.id, tutor.id, "password", "token", password]) expect(text.toLowerCase()).not.toContain(never.toLowerCase());
    const copy = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(copy).sort()).toEqual(["account", "aiChats", "community", "dataRequests", "feedback", "formerShop", "giftsGiven", "groups", "invitations", "learning", "madeAt", "notes", "orders", "parentContact", "pilot", "records", "referralCodes", "subscriptions", "tickets", "writtenWork"]);
    expect(copy).toMatchObject({ orders: [{ totalCents: 63_000, courses: [{ priceCents: 63_000 }], receipts: [{}] }], learning: { tests: [{}], lessons: [{}], courses: [{}] } });

    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 day' where user_id = $1", [who.id]);
    expect(await refusal(open(who.browser))).toBe("PASSWORD_REQUIRED");
    await server.sql("update identity.sessions set password_confirmed_at = now() where user_id = $1", [who.id]);
    const path = join(server.files, "copies", id);
    expect(existsSync(path)).toBe(true);
    await server.sql("update app.data_requests set copy_ends_at = now() where id = $1", [id]);
    expect(await refusal(open(who.browser))).toBe("NOT_FOUND");
    await run();
    expect(existsSync(path)).toBe(false);
  });

  it("is not kept when the request was withdrawn meanwhile", async () => {
    const who = await person();
    const { id } = await say(who, "copy");
    await ok(act(id, "take"));
    await server.sql("update app.data_requests set copy_asked_at = now(), copy_tried_at = now() where id = $1", [id]);
    await ok(who.browser.send("POST /data-requests/[id]/withdraw", undefined, { id }));
    expect((await server.sql<{ ready: boolean }>("select app.copy_is_ready($1) as ready", [id]))[0]!.ready).toBe(false);
    const path = join(server.files, "copies", id);
    const save = () => {
      mkdirSync(join(server.files, "copies"), { recursive: true });
      writeFileSync(path, who.word);
    };
    save();
    await run();
    await expect.poll(() => existsSync(path)).toBe(false);
    // The server that was making it saves it only now, and stops before it can take it away.
    save();
    await run();
    expect(existsSync(path)).toBe(true);
    const due = () => server.sql<{ minutes: number }>("select round(extract(epoch from at - now()) / 60)::integer as minutes from app.later_moments() where at > now() + interval '1 minute' and at <= now() + interval '10 minutes'");
    expect(await due()).toContainEqual({ minutes: 10 });
    await server.sql("update app.data_requests set copy_tried_at = copy_tried_at - interval '10 minutes', copy_removed_at = copy_removed_at - interval '10 minutes' where id = $1", [id]);
    await run();
    await expect.poll(() => existsSync(path)).toBe(false);
    expect((await server.sql("select app.copy_removal_at(requests) as at from app.data_requests requests where id = $1", [id]))).toEqual([{ at: null }]);
  });
});

describe("deleting an account", () => {
  it("waits for what is open, and then leaves only what the law and others need", async () => {
    const [who, other] = [await person(), await person()];
    const { line, fileId, postId, threadId, begunId } = await live(who, other);
    const { id, number } = await read(dataRequestSchema, who.browser, "POST /data-requests", { kind: "deletion", message: `Please, ${who.word}`, givesUpAccess: true });
    await ok(act(id, "take"));
    // The course was paid for and still runs. Staff end the access that the person gives up.
    expect(await look(id)).toMatchObject({ actions: ["refuse"], givesUpAccess: true, blockedBy: ["paidAccess"] });
    expect(await refusal(act(id, "delete", { confirm: number }))).toBe("ACTION_FORBIDDEN");
    await takeCourse(server, line);
    const seen = await look(id);
    expect(seen).toMatchObject({ actions: ["delete", "refuse"], blockedBy: [], person: { id: who.id, name: who.word, email: who.email } });
    const groups = Object.fromEntries(seen.groups.map(({ group, records, outcome }) => [group, [records > 0, outcome]]));
    expect(groups).toEqual({
      account: [true, "delete"], parentContact: [true, "delete"], learning: [true, "delete"], writtenWork: [true, "delete"], notes: [true, "delete"], community: [true, "anonymise"], tickets: [true, "delete"], aiChats: [true, "delete"],
      orders: [true, "keep"], audit: [true, "keep"],
    });
    expect(seen.groups.find(({ group }) => group === "orders")!.keptUntil).toBe(`${Number(seen.createdAt.slice(0, 4)) + 7}${new Date(Date.parse(seen.createdAt) + 8 * 3_600_000).toISOString().slice(4, 10)}`);
    expect(await refusal(act(id, "delete", { confirm: "DR-OTHER" }))).toBe("VALIDATION_FAILED, confirm INVALID_FORMAT");
    const [money] = await server.sql("select count(*), sum(amount_cents) from app.ledger_entries");

    const key = randomUUID();
    const send = () => admin.browser.send("POST /managed-data-requests/[id]/actions", { action: "delete", version: seen.version, answer: null, confirm: number }, { id, key });
    const replies = await Promise.all([send(), send()]);
    expect(replies.map(({ status }) => status)).toEqual([200, 200]);
    expect(await look(id)).toMatchObject({ state: "done", message: "", person: { id: who.id, name: null, email: null }, actions: [] });
    await expect.poll(() => kindsTo(server, who.email).filter((kind) => kind === "accountDeleted")).toHaveLength(1);

    // Bytes first, then the row. Nothing has their word any more. The order stays, by its number and amounts.
    await run();
    await expect.poll(() => server.sql("select from app.files where id = $1", [fileId])).toEqual([]);
    expect(await tablesWith(who.word)).toEqual([]);
    expect(await server.sql("select count(*), sum(amount_cents) from app.ledger_entries")).toEqual([money]);
    expect(await who.browser.viewer().catch(() => null)).toBeNull();
    expect((await who.browser.send("POST /auth/sign-in", { email: who.email, password })).ok).toBe(false);

    // In another's thread there is a gap.
    expect((await server.sql<{ state: string; body: string | null }>("select state, body from app.posts where id = $1", [postId]))[0]).toEqual({ state: "deleted", body: null });
    const { items } = await read(repliesResponseSchema, other.browser, "GET /community/threads/[id]/replies", undefined, { id: begunId });
    expect(items).toMatchObject([{ id: postId, state: "deleted", body: null, author: null }, { body: `${other.word} answers` }]);
    expect(await refusal(other.browser.send("GET /community/threads/[id]", undefined, { id: threadId }))).toBe("NOT_FOUND");
    expect(await tablesWith(other.word)).toContain("app.posts");
    // The same address can begin again.
    const again = new Browser();
    const earlier = codesTo(server, who.email).length;
    const { challengeId } = codeChallengeSchema.parse(await (await again.send("POST /auth/register", registration(who.email))).json());
    await expect.poll(() => codesTo(server, who.email).length).toBeGreaterThan(earlier);
    await again.viewer("POST /auth/register/confirm", { challengeId, code: codesTo(server, who.email).at(-1) });
    expect(await idOf(server, who.email)).not.toBe(who.id);
  });

  it("leaves no copy that was being made, no name in a preview, and no post that can come back", async () => {
    const [who, other] = [await person(), await person()];
    const { line, threadId } = await live(who, other);
    await takeCourse(server, line);
    const [post] = await server.sql<{ id: string }>("select id from app.posts where thread_id = $1", [threadId]);
    await ok(who.browser.send("PUT /community/posts/[id]", { revision: 1, body: "Call me on 9123 4567", title: `${who.word} asks something`, tags: [] }, { id: post!.id }));
    await read(accessPreviewSchema, admin.browser, "POST /access-changes/previews", { learnerIds: [who.id], change: { change: "grant", courseId: course.id, endsOn: "2999-01-01" } });
    expect(await tablesWith(who.word)).toContain("app.access_previews");
    const copy = await say(who, "copy");
    await ok(act(copy.id, "take"));
    await server.sql("update app.data_requests set copy_asked_at = now() where id = $1", [copy.id]);
    expect(await server.sql("select id from app.take_copy()")).toEqual([{ id: copy.id }]);
    // The server that was making it had saved the bytes, and stopped before it could say so.
    const path = join(server.files, "copies", copy.id);
    mkdirSync(join(server.files, "copies"), { recursive: true });
    writeFileSync(path, who.word);

    const { id, number } = await say(who, "deletion");
    await ok(act(id, "take"));
    await ok(act(id, "delete", { confirm: number }));
    expect(await server.sql("select app.copy_is_ready($1) as ready", [copy.id])).toEqual([{ ready: false }]);
    await run();
    await expect.poll(() => existsSync(path)).toBe(false);
    await expect.poll(() => server.sql("select from app.files where sender_id = $1", [who.id])).toEqual([]);
    expect(await tablesWith(who.word)).toEqual([]);
    expect(await server.sql("select state from app.data_requests where id = $1", [copy.id])).toEqual([{ state: "withdrawn" }]);
    expect(await server.sql("select state from app.moderation_cases where post_id = $1", [post!.id])).toEqual([{ state: "closed" }]);
  });

  it("is refused for staff, and with an open order, refund or dispute", async () => {
    const who = await person();
    const { lineIds, payment } = await giveCourse(server, who.id, course.id);
    await takeCourse(server, lineIds[0]!);
    const { id } = await say(who, "deletion");
    await ok(act(id, "take"));
    const canDelete = async () => (await look(id)).actions.includes("delete");
    expect(await canDelete()).toBe(true);
    await server.sql("insert into app.disputes (provider, reference, payment_id) values ('simulated', $2, $1)", [payment, `d-${payment}`]);
    expect(await look(id)).toMatchObject({ blockedBy: ["openDispute"], givesUpAccess: false });
    expect(await canDelete()).toBe(false);
    await server.sql("update app.disputes set outcome = 'won', ended_at = now() where payment_id = $1", [payment]);
    expect(await canDelete()).toBe(true);
    await server.sql("insert into app.workspace_access (person_id, workspace) values ($1, 'support')", [who.id]);
    expect((await look(id)).blockedBy).toEqual(["staffAccess"]);
    expect(await canDelete()).toBe(false);
    await server.sql("delete from app.workspace_access where person_id = $1 and workspace = 'support'", [who.id]);
    await server.sql("update identity.sessions set second_step_confirmed_at = now() - interval '1 day', password_confirmed_at = now() - interval '1 day' where user_id = $1", [admin.id]);
    const { version, number } = await look(id);
    expect(await refusal(admin.browser.send("POST /managed-data-requests/[id]/actions", { action: "delete", version, answer: null, confirm: number }, { id }))).toMatch(/PASSWORD_REQUIRED|SECOND_STEP_REQUIRED/);
  });

  /** A new table with something about a person has to be decided about here. */
  it("knows every table that names a person", async () => {
    const tables = await server.sql<{ name: string }>(`select distinct conrelid::regclass::text as name from pg_constraint join pg_attribute on attrelid = conrelid and attnum = conkey[1]
      where confrelid = 'identity.users'::regclass and contype = 'f' and attname in ('person_id', 'user_id', 'sender_id', 'blocked_id', 'author_id') order by 1`);
    const [{ source }] = (await server.sql<{ source: string }>("select string_agg(prosrc, ' ') as source from pg_proc where oid in ('app.erase_person'::regproc, 'app.erase_learner'::regproc, 'app.erase_from_former_shop'::regproc, 'app.erase_later_records'::regproc)")) as [{ source: string }];
    const staffOnly = ["app.staff_members", "app.alert_recipients", "app.staff_requests", "app.announcements", "app.dispute_notes", "app.question_corrections"];
    const kept = ["app.orders", "app.data_requests", "app.decisions", "app.ai_uses", "app.ticket_messages"];
    const missing = tables.map(({ name }) => name).filter((name) => !new RegExp(`${name}\\b`).test(source) && !staffOnly.includes(name) && !kept.includes(name));
    expect(missing).toEqual([]);
  });
});

describe("the yearly list", () => {
  it("shows what was not used for a year, and somebody decides about each", async () => {
    const [idle, busy] = [await person(), await person()];
    const list = async (more = "") => (await read(retentionResponseSchema, admin.browser, "GET /retention", undefined, { query: `?limit=100${more}` })).items;
    expect((await list()).filter(({ id }) => id === idle.id)).toEqual([]);
    const { lineIds } = await giveCourse(server, busy.id, course.id);
    await server.sql("update identity.users set created_at = created_at - interval '2 years' where id = any($1)", [[idle.id, busy.id]]);
    await server.sql("update identity.sessions set last_used_at = now() - interval '14 months' where user_id = any($1)", [[idle.id, busy.id]]);
    await server.sql("insert into app.staff_invitations (email, workspaces, created_at, expires_at, ended_at, ending) values ('gone-invitation@example.invalid', '{tutor}', now() - interval '2 years', now() - interval '23 months', now() - interval '23 months', 'withdrawn')");
    await server.sql("insert into app.tickets (id, person_id, topic, subject, state, created_at, updated_at) values ($1, $2, 'other', 'Old', 'closed', now() - interval '2 years', now() - interval '13 months')", [randomUUID(), busy.id]);
    const seen = await list();
    expect(seen.map(({ kind }) => kind).sort()).toEqual(["account", "closedTicket", "endedInvitation"]);
    expect(seen.find(({ kind }) => kind === "account")).toMatchObject({ id: idle.id, label: idle.email, records: 1 });
    expect(await list("&kind=closedTicket")).toHaveLength(1);
    expect(lineIds).toHaveLength(1);

    const decide = (id: string, decision: string, key?: string) => admin.browser.send("POST /retention/[id]", { decision, reason: "Looked at it" }, { id, key });
    const [ticket, invitation] = [seen.find(({ kind }) => kind === "closedTicket")!, seen.find(({ kind }) => kind === "endedInvitation")!];
    expect((await decide(ticket.id, "keep")).status).toBe(204);
    expect(await refusal(decide(ticket.id, "delete"))).toBe("NOT_FOUND");
    expect((await decide(invitation.id, "delete")).status).toBe(204);
    expect(await tablesWith("gone-invitation")).toEqual([]);
    // They came back just before.
    await server.sql("update identity.sessions set last_used_at = now() where user_id = $1", [idle.id]);
    expect(await refusal(decide(idle.id, "delete"))).toBe("NOT_FOUND");
    await server.sql("update identity.sessions set last_used_at = now() - interval '14 months' where user_id = $1", [idle.id]);
    const key = randomUUID();
    expect((await Promise.all([decide(idle.id, "delete", key), decide(idle.id, "delete", key)])).map(({ status }) => status)).toEqual([204, 204]);
    expect(await tablesWith(idle.word)).toEqual([]);
    expect(await list()).toEqual([]);
  });

  it("offers requests about personal data that ended four years ago", async () => {
    const who = await person();
    const list = async () => (await read(retentionResponseSchema, admin.browser, "GET /retention", undefined, { query: "?limit=100&kind=oldDataRequest" })).items;
    const { id, number } = await say(who, "correction");
    await ok(act(id, "take"));
    await ok(act(id, "refuse", { answer: "It is right as it is" }));
    await server.sql("update app.data_requests set created_at = created_at - interval '4 years', ended_at = ended_at - interval '4 years' + interval '1 day' where id = $1", [id]);
    expect(await list()).toEqual([]);
    await server.sql("update app.data_requests set ended_at = ended_at - interval '2 days' where id = $1", [id]);
    expect(await list()).toMatchObject([{ id, label: number, records: 1 }]);
    expect((await admin.browser.send("POST /retention/[id]", { decision: "delete", reason: "Nobody needs it" }, { id })).status).toBe(204);
    expect((await mine(who)).map((one) => one.id)).not.toContain(id);
  });
});
