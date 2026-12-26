import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { courseDetailSchema } from "../../src/contracts/catalogue";
import {
  managedCourseSchema,
  managedCoursesResponseSchema,
  managedSubjectSchema,
  managedSubjectsResponseSchema,
  type CourseAction,
} from "../../src/contracts/publishing";
import { staffWorkspaces } from "../../src/contracts/staff";
import { algebraDraft, emptyDraft } from "../support/catalogue-examples";
import { Browser, logLines, registerFully, startServer, type TestServer } from "./browser";
import { act, courseLike, draft, managed, publishCourse, read, refreshProof, refusal, save, sendAction, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

let server: TestServer;
/** One connection as the web app's login, so that every query here reuses it. */
let pool: Pool;
let [owner, otherTutor, admin, otherAdmin, both, content]: Staff[] = [];
let count = 0;
const slug = () => `made-up-course-${++count}`;

beforeAll(async () => {
  server = await startServer();
  pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
  owner = await staffMember(server, "owner@example.invalid", "tutor");
  otherTutor = await staffMember(server, "other-tutor@example.invalid", "tutor");
  admin = await staffMember(server, "admin@example.invalid", "admin");
  otherAdmin = await staffMember(server, "other-admin@example.invalid", "admin");
  both = await staffMember(server, "both@example.invalid", "tutor", "admin");
  content = await staffMember(server, "content@example.invalid", "content");
}, 120_000);
afterAll(async () => {
  await pool?.end();
  await server?.stop();
});
beforeEach(() => refreshProof(server));

/** Runs one query as the web app does, for a person or for a visitor. */
async function as(person: Staff | null, text: string, values: unknown[] = []) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    if (person) await client.query("select set_config('app.person_id', $1, true)", [person.id]);
    return (await client.query(text, values)).rows;
  } finally {
    await client.query("rollback");
    client.release();
  }
}
const isPublic = async (address: string) => (await as(null, "select from app.public_courses where slug = $1", [address])).length === 1;
const shownTitle = async (address: string) =>
  (await as(null, "select content -> 'title' ->> 'en' as title from app.public_courses where slug = $1", [address]))[0]?.title;
/** Lets the time of a scheduled version pass. */
const letTimePass = (id: string) =>
  server.sql("update app.course_versions set public_from = now() - interval '1 second' where course_id = $1 and public_from > now()", [id]);
const lastAudit = async () => (await server.sql<Record<string, unknown>>("select * from app.audit_events order by id desc limit 1"))[0];

describe("the web app's login", () => {
  it.each(["subjects", "courses", "course_versions", "course_parts", "content_items", "content_versions", "publishing_events", "publication"])(
    "cannot read or write app.%s directly, whoever is signed in",
    async (table) => {
      for (const query of [`select * from app.${table}`, `delete from app.${table}`]) {
        await expect(as(admin!, query)).rejects.toMatchObject({ code: "42501" });
      }
    },
  );

  it.each([
    "select * from app.live_courses",
    "select * from app.live_content",
    "select app.publication_changed()",
    "select app.record_publishing('course', gen_random_uuid(), null, 'publish', 1, null, null)",
    "select app.lock_order('faqs')",
  ])("cannot: %s", async (query) => {
    await expect(as(admin!, query)).rejects.toMatchObject({ code: "42501" });
  });

  it("shows a visitor published records only, and a tutor only their own drafts", async () => {
    const [hidden, shown] = [slug(), slug()];
    const { id } = await draft(owner!, courseLike(hidden));
    await publishCourse(owner!, admin!, courseLike(shown));
    expect(await isPublic(hidden)).toBe(false);
    expect(await isPublic(shown)).toBe(true);
    const sees = async (person: Staff | null) => (await as(person, "select from app.managed_courses where id = $1", [id])).length;
    expect([await sees(owner!), await sees(admin!), await sees(otherTutor!), await sees(content!), await sees(null)]).toEqual([1, 1, 0, 0, 0]);
    expect(await as(null, "select * from app.managed_course_events")).toEqual([]);
    expect(await as(otherTutor!, "select from app.managed_course_events where course_id = $1", [id])).toEqual([]);
  });

  it.each(["tutor", "admin"])("loses everything with the %s workspace", async (workspace) => {
    const person = await staffMember(server, `former-${workspace}@example.invalid`, workspace as "tutor" | "admin");
    const { id } = await draft(workspace === "tutor" ? person : owner!, courseLike(slug()));
    expect((await managed(person, id)).id).toBe(id);
    await server.sql("delete from app.workspace_access where person_id = $1", [person.id]);
    expect(await as(person, "select from app.managed_courses where id = $1", [id])).toEqual([]);
    expect(await refusal(person.browser.send("GET /managed-courses/[id]", undefined, { id }))).toBe("FORBIDDEN");
  });
});

describe("who may ask", () => {
  it("refuses visitors, students and other staff", async () => {
    const student = await registerFully(server, "student@example.invalid");
    const { id } = await draft(owner!, courseLike(slug()));
    for (const [browser, code] of [[new Browser(), "UNAUTHENTICATED"], [student, "FORBIDDEN"], [content!.browser, "FORBIDDEN"]] as const) {
      for (const query of ["?view=own", "?view=all"]) expect(await refusal(browser.send("GET /managed-courses", undefined, { query }))).toBe(code);
      expect(await refusal(browser.send("POST /managed-courses", {}))).toBe(code);
      expect(await refusal(browser.send("GET /managed-courses/[id]", undefined, { id }))).toBe(code);
      expect(await refusal(browser.send("PUT /managed-courses/[id]/draft", {}, { id }))).toBe(code);
      expect(await refusal(browser.send("GET /managed-courses/[id]/preview", undefined, { id }))).toBe(code);
      expect(await refusal(browser.send("POST /managed-courses/[id]/actions", {}, { id }))).toBe(code);
      expect(await refusal(browser.send("GET /admin/subjects"))).toBe(code);
      expect(await refusal(browser.send("PUT /admin/subjects/[key]", {}, { parts: { key: "history" } }))).toBe(code);
    }
  });

  it("only the workspaces in the database count for the same actions as in the permission list", async () => {
    const { id } = await draft(owner!, courseLike(slug()));
    for (const workspace of staffWorkspaces) {
      const person = await staffMember(server, `one-${workspace.toLowerCase()}@example.invalid`, workspace);
      const sees = (await as(person, "select from app.managed_courses where id = $1", [id])).length === 1;
      const { permissions } = (await person.browser.viewer())!;
      expect([workspace, sees]).toEqual([workspace, permissions.includes("course.approve")]);
    }
  });

  it("another tutor finds nothing, whatever they ask", async () => {
    const course = await draft(owner!, courseLike(slug()));
    const { browser } = otherTutor!;
    const { id } = course;
    expect(await refusal(browser.send("GET /managed-courses/[id]", undefined, { id }))).toBe("NOT_FOUND");
    expect(await refusal(browser.send("GET /managed-courses/[id]/preview", undefined, { id, query: "?locale=en" }))).toBe("NOT_FOUND");
    expect(await refusal(browser.send("PUT /managed-courses/[id]/draft", { version: course.version, content: courseLike(slug()) }, { id }))).toBe("NOT_FOUND");
    for (const action of ["submit", "approve", "publish", "withdraw", "archive"] as const) {
      expect(await refusal(sendAction(otherTutor!, course, action))).toBe("NOT_FOUND");
    }
    // Exactly like one that never existed.
    expect(await refusal(sendAction(otherTutor!, { ...course, id: randomUUID() }, "submit"))).toBe("NOT_FOUND");
    expect(await refusal(sendAction(otherTutor!, { ...course, id: "not-an-id" }, "submit"))).toBe("NOT_FOUND");
    expect(await managed(owner!, id)).toEqual(course);
  });

  it("a Super admin reads a draft and cannot edit it", async () => {
    const course = await draft(owner!, courseLike(slug()));
    expect(await managed(admin!, course.id)).toMatchObject({ canEdit: false, actions: [], ownerName: "Tai Man Chan" });
    const body = { version: course.version, content: course.content };
    expect(await refusal(admin!.browser.send("PUT /managed-courses/[id]/draft", body, { id: course.id }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(admin!.browser.send("POST /managed-courses", { title: algebraDraft.title, type: "bundle", subject: "history" }))).toBe("FORBIDDEN");
  });
});

describe("a draft", () => {
  it("starts empty and saves what the tutor wrote", async () => {
    const request = { title: { en: "", "zh-HK": "未完成的課程" }, type: "digitalNotes", subject: "history" };
    const created = await owner!.browser.send("POST /managed-courses", request);
    expect(created.status).toBe(201);
    const course = managedCourseSchema.parse(await created.json());
    expect(course).toMatchObject({ version: 1, working: { number: 1, state: "draft" }, live: null, canEdit: true, actions: ["submit", "archive"] });
    // 12 months, unless the tutor changes it.
    expect(course.content.accessDays).toBe(365);
    const saved = await save(owner!, course, { ...emptyDraft, bundledCourses: [] });
    expect(saved).toMatchObject({ version: 2, content: emptyDraft, slugFixed: false, liveContent: null, missingCourses: [] });
  });

  it("is refused with a subject that does not exist, and cannot start in a hidden one", async () => {
    const course = await draft(owner!, courseLike(slug()));
    const body = { version: course.version, content: courseLike(slug(), { subject: "astrology" }) };
    expect(await refusal(owner!.browser.send("PUT /managed-courses/[id]/draft", body, { id: course.id }))).toBe("VALIDATION_FAILED, subject INVALID_FORMAT");
    await server.sql("update app.subjects set hidden = true where key = 'geography'");
    const request = { title: algebraDraft.title, type: "digitalNotes", subject: "geography" };
    expect(await refusal(owner!.browser.send("POST /managed-courses", request))).toBe("VALIDATION_FAILED, subject INVALID_FORMAT");
    await server.sql("update app.subjects set hidden = false where key = 'geography'");
  });

  it("is never saved over a change that was not seen, and a repeated save succeeds", async () => {
    const course = await draft(owner!, courseLike(slug()));
    const { id, version } = course;
    const first = { version, content: { ...course.content, examYear: 2028 } };
    const send = (body: object) => owner!.browser.send("PUT /managed-courses/[id]/draft", body, { id });
    const saved = managedCourseSchema.parse(await (await send(first)).json());
    expect(managedCourseSchema.parse(await (await send(first)).json())).toEqual(saved);
    expect(await refusal(send({ version, content: { ...course.content, examYear: 2029 } }))).toBe("CONFLICT");
    // Two tabs at the same moment.
    const replies = await Promise.all([2030, 2031].map((examYear) => send({ version: saved.version, content: { ...course.content, examYear } })));
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("may be 256 KB, and no more", async () => {
    const course = await draft(owner!, courseLike(slug()));
    const long = (blocks: number) => ({
      ...course.content,
      description: { en: Array.from({ length: blocks }, () => ({ kind: "paragraph" as const, text: "a".repeat(5000) })), "zh-HK": [] },
    });
    expect((await save(owner!, course, long(48))).content.description.en).toHaveLength(48);
    const body = { version: course.version + 1, content: long(53) };
    expect(await refusal(owner!.browser.send("PUT /managed-courses/[id]/draft", body, { id: course.id }))).toBe("PAYLOAD_TOO_LARGE");
  });

  it("cannot take the address of another course, even an archived one, or its modules and lessons", async () => {
    const taken = await draft(owner!, courseLike(slug()));
    await act(owner!, taken, "archive");
    const course = await draft(otherTutor!, courseLike(slug()));
    const send = (changes: object) =>
      otherTutor!.browser.send("PUT /managed-courses/[id]/draft", { version: course.version, content: { ...course.content, ...changes } }, { id: course.id });
    expect(await refusal(send({ slug: taken.content.slug }))).toBe("VALIDATION_FAILED, slug ALREADY_USED");
    expect(await refusal(send({ modules: taken.content.modules }))).toBe("VALIDATION_FAILED, modules ALREADY_USED");
    const [part] = course.content.modules;
    const lessons = taken.content.modules[0]!.lessons;
    expect(await refusal(send({ modules: [{ ...part, lessons }] }))).toBe("VALIDATION_FAILED, modules ALREADY_USED");
    expect(await managed(otherTutor!, course.id)).toEqual(course);
  });

  it("keeps the address that two people ask for at once for one of them", async () => {
    const [mine, theirs] = [await draft(owner!, courseLike(slug())), await draft(otherTutor!, courseLike(slug()))];
    const wanted = slug();
    const replies = await Promise.all(
      ([[owner!, mine], [otherTutor!, theirs]] as const).map(([{ browser }, { id, version, content }]) =>
        browser.send("PUT /managed-courses/[id]/draft", { version, content: { ...content, slug: wanted } }, { id }),
      ),
    );
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 422]);
  });

  it("starts once for each key", async () => {
    const body = { title: { en: "Asked twice", "zh-HK": "" }, type: "digitalNotes", subject: "history" };
    const key = randomUUID();
    const replies = await Promise.all([1, 2, 3].map(() => owner!.browser.send("POST /managed-courses", body, { key })));
    const ids = await Promise.all(replies.map(async (reply) => managedCourseSchema.parse(await reply.json()).id));
    expect(new Set(ids).size).toBe(1);
    expect(await refusal(owner!.browser.send("POST /managed-courses", { ...body, type: "bundle" }, { key }))).toBe("CONFLICT");
    // Another person's key is their own.
    expect(managedCourseSchema.parse(await (await otherTutor!.browser.send("POST /managed-courses", body, { key })).json()).id).not.toBe(ids[0]);
  });
});

describe("review and publication", () => {
  it("goes from a draft to visitors, and records each decision", async () => {
    const address = slug();
    const course = await draft(owner!, courseLike(address));
    const submitted = await act(owner!, course, "submit");
    expect(submitted).toMatchObject({ working: { state: "inReview" }, canEdit: false, actions: ["takeBack"] });
    expect((await managed(admin!, course.id)).actions).toEqual(["approve", "return"]);
    const returned = await act(admin!, submitted, "return", { note: "Say more.\nMuch more." });
    expect(returned.history[0]).toMatchObject({ action: "return", number: 1, byName: "Tai Man Chan", note: "Say more.\nMuch more." });
    expect(await managed(owner!, course.id)).toMatchObject({ working: { state: "returned" }, actions: ["submit", "archive"], canEdit: true });
    const edited = await save(owner!, returned, courseLike(address));
    expect(edited.working?.state).toBe("draft");
    const approved = await act(admin!, await act(owner!, edited, "submit"), "approve");
    expect(approved).toMatchObject({ working: { state: "approved" }, actions: ["publish"] });
    expect(await isPublic(address)).toBe(false);
    const published = await act(admin!, approved, "publish");
    expect(published).toMatchObject({ working: null, live: { number: 1, state: "published" }, slugFixed: true, actions: ["withdraw"] });
    expect(published.history.map(({ action }) => action)).toEqual(["publish", "approve", "submit", "return", "submit"]);
    expect(await isPublic(address)).toBe(true);
    const audit = await lastAudit();
    expect(audit).toMatchObject({ actor_id: admin!.id, action: "course.publish", record_id: course.id, record_number: 1, reason: null });
    expect(logLines.some((line) => line.includes(String(audit!.request_id)))).toBe(true);
    // Comments stay on the course.
    expect(JSON.stringify(await server.sql("select * from app.audit_events"))).not.toContain("Say more");
  });

  it("keeps the approved version public while a newer one is written, reviewed and scheduled", async () => {
    const address = slug();
    const first = await publishCourse(owner!, admin!, courseLike(address, { title: { en: "First", "zh-HK": "一" } }));
    const second = { ...first.content, title: { en: "Second", "zh-HK": "二" } };
    let course = await save(owner!, first, second);
    expect(course).toMatchObject({ working: { number: 2, state: "draft" }, live: { number: 1, state: "published" }, liveContent: { title: { en: "First" } } });
    for (const [person, action] of [[owner, "submit"], [admin, "return"], [owner, "submit"], [admin, "approve"]] as const) {
      course = await act(person!, course, action);
      expect(await shownTitle(address)).toBe("First");
    }
    course = await act(admin!, course, "publish", { publishAt: "2099-01-01T00:00:00Z" });
    expect(course.working).toEqual({ number: 2, state: "scheduled", publishAt: "2099-01-01T00:00:00.000Z" });
    expect(await shownTitle(address)).toBe("First");
    await letTimePass(course.id);
    expect(await shownTitle(address)).toBe("Second");
    // Nothing was written when the time passed, so the version that staff last read still works.
    expect(await managed(admin!, course.id)).toMatchObject({ version: course.version, working: null, live: { number: 2, state: "published" } });
    await act(admin!, course, "withdraw");
    // The older version does not come back.
    expect(await isPublic(address)).toBe(false);
  });

  it("nobody approves or publishes their own course, even with two roles", async () => {
    const course = await draft(both!, courseLike(slug()));
    const submitted = await act(both!, course, "submit");
    expect(submitted.actions).toEqual(["takeBack"]);
    for (const action of ["approve", "return", "publish"] as const) {
      expect(await refusal(sendAction(both!, submitted, action))).toBe("ACTION_FORBIDDEN");
    }
    const approved = await act(admin!, submitted, "approve");
    expect(await refusal(sendAction(both!, approved, "publish"))).toBe("ACTION_FORBIDDEN");
    const scheduled = await act(admin!, approved, "publish", { publishAt: "2099-01-01T00:00:00Z" });
    expect(await refusal(sendAction(both!, scheduled, "takeBack"))).toBe("ACTION_FORBIDDEN");
    await letTimePass(course.id);
    expect(await refusal(sendAction(both!, scheduled, "withdraw"))).toBe("ACTION_FORBIDDEN");
    // Someone else's is fine.
    await act(both!, await act(owner!, await draft(owner!, courseLike(slug())), "submit"), "approve");
  });

  it("nobody approves a version they wrote, after the course went to someone else", async () => {
    const submitted = await act(both!, await draft(both!, courseLike(slug())), "submit");
    await server.sql("update app.courses set owner_id = $1 where id = $2", [owner!.id, submitted.id]);
    expect(await refusal(sendAction(both!, submitted, "approve"))).toBe("ACTION_FORBIDDEN");
  });

  it("an owner cannot do what belongs to an approver, or the other way round", async () => {
    const course = await draft(owner!, courseLike(slug()));
    expect(await refusal(sendAction(admin!, course, "submit"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(sendAction(admin!, course, "archive"))).toBe("ACTION_FORBIDDEN");
    const submitted = await act(owner!, course, "submit");
    expect(await refusal(sendAction(admin!, submitted, "takeBack"))).toBe("ACTION_FORBIDDEN");
    for (const action of ["approve", "return", "publish", "withdraw"] as const) {
      expect(await refusal(sendAction(owner!, submitted, action))).toBe("ACTION_FORBIDDEN");
    }
  });

  it("asks for the password and the second step before approving and publishing, not before withdrawing", async () => {
    const submitted = await act(owner!, await draft(owner!, courseLike(slug())), "submit");
    const forget = (column: string) => server.sql(`update identity.sessions set ${column} = now() - interval '11 minutes' where user_id = $1`, [admin!.id]);
    await forget("password_confirmed_at");
    expect(await refusal(sendAction(admin!, submitted, "approve"))).toBe("PASSWORD_REQUIRED");
    await refreshProof(server);
    const approved = await act(admin!, submitted, "approve");
    await forget("second_step_confirmed_at");
    expect(await refusal(sendAction(admin!, approved, "publish"))).toBe("SECOND_STEP_REQUIRED");
    // An owner is refused, not asked for a password.
    expect(await refusal(sendAction(owner!, approved, "publish"))).toBe("ACTION_FORBIDDEN");
    await refreshProof(server);
    const published = await act(admin!, approved, "publish");
    await forget("password_confirmed_at");
    await act(admin!, published, "withdraw");
  });

  it("two people who act at the same moment get one result and one conflict", async () => {
    const submitted = await act(owner!, await draft(owner!, courseLike(slug())), "submit");
    const decisions = await Promise.all([sendAction(admin!, submitted, "approve"), sendAction(otherAdmin!, submitted, "return")]);
    expect(decisions.map(({ status }) => status).sort()).toEqual([200, 409]);
    const again = await act(owner!, await draft(owner!, courseLike(slug())), "submit");
    const races = await Promise.all([sendAction(admin!, again, "approve"), sendAction(owner!, again, "takeBack")]);
    expect(races.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("a repeated request does nothing twice, even after other changes", async () => {
    const course = await draft(owner!, courseLike(slug()));
    const key = randomUUID();
    const replies = await Promise.all([1, 2, 3].map(() => sendAction(owner!, course, "submit", {}, { key })));
    expect(replies.map(({ status }) => status)).toEqual([200, 200, 200]);
    const approved = await act(admin!, await managed(admin!, course.id), "approve");
    expect(approved.history.map(({ action }) => action)).toEqual(["approve", "submit"]);
    const repeated = await sendAction(owner!, course, "submit", {}, { key });
    expect(managedCourseSchema.parse(await repeated.json()).working?.state).toBe("approved");
    expect(await refusal(sendAction(owner!, course, "archive", {}, { key }))).toBe("CONFLICT");
    // The key does not give the course to someone who may not see it.
    expect(await refusal(sendAction(otherTutor!, course, "submit", {}, { key }))).toBe("NOT_FOUND");
  });

  it("refuses what is not possible now", async () => {
    const course = await draft(owner!, courseLike(slug()));
    for (const action of ["approve", "return", "publish", "withdraw"] as const) {
      expect(await refusal(sendAction(admin!, course, action))).toBe("CONFLICT");
    }
    const submitted = await act(owner!, course, "submit");
    const body = { version: submitted.version, content: courseLike(slug()) };
    expect(await refusal(owner!.browser.send("PUT /managed-courses/[id]/draft", body, { id: course.id }))).toBe("CONFLICT");
    expect(await refusal(sendAction(owner!, submitted, "archive"))).toBe("CONFLICT");
    expect(await refusal(sendAction(admin!, course, "approve"))).toBe("CONFLICT"); // An old version.
    const taken = await act(owner!, submitted, "takeBack");
    expect(taken.working?.state).toBe("draft");
    // Editing an approved version loses the approval.
    const approved = await act(admin!, await act(owner!, taken, "submit"), "approve");
    const edited = await save(owner!, approved, { ...approved.content, price: { amountCents: 100, currency: "HKD" } });
    expect(edited.working?.state).toBe("draft");
    expect(await refusal(sendAction(admin!, edited, "publish"))).toBe("CONFLICT");
  });
});

describe("what a course needs", () => {
  it("names everything that is missing", async () => {
    const course = await draft(owner!, { ...emptyDraft, title: { en: "", "zh-HK": "未完成" } });
    expect(await refusal(sendAction(owner!, course, "submit"))).toBe(
      "VALIDATION_FAILED, " +
        ["slug", "title.en", "summary.en", "summary.zh-HK", "description.en", "description.zh-HK", "forms", "price", "accessDays", "objectives"]
          .map((path) => `${path} REQUIRED`)
          .join(", "),
    );
    expect((await managed(owner!, course.id)).working?.state).toBe("draft");
  });

  it("refuses a hidden subject, an unknown tutor and a course that is not public, at every step", async () => {
    const part = await publishCourse(owner!, admin!, courseLike(slug()));
    const other = await publishCourse(owner!, admin!, courseLike(slug()));
    const bundle = courseLike(slug(), { type: "bundle", subject: "economics", modules: [], bundledCourses: [part.id, other.id], tutors: [randomUUID()] });
    let course = await draft(owner!, bundle);
    expect(await refusal(sendAction(owner!, course, "submit"))).toBe("VALIDATION_FAILED, tutors.0 INVALID_FORMAT");
    course = await save(owner!, course, { ...bundle, tutors: [], bundledCourses: [part.id, course.id] });
    expect(await refusal(sendAction(owner!, course, "submit"))).toBe("VALIDATION_FAILED, bundledCourses.1 INVALID_FORMAT");
    const submitted = await act(owner!, await save(owner!, course, { ...bundle, tutors: [] }), "submit");

    await server.sql("update app.subjects set hidden = true where key = 'economics'");
    expect(await refusal(sendAction(admin!, submitted, "approve"))).toBe("VALIDATION_FAILED, subject INVALID_FORMAT");
    await server.sql("update app.subjects set hidden = false where key = 'economics'");
    const approved = await act(admin!, submitted, "approve");
    const withdrawn = await act(admin!, part, "withdraw");
    expect(await refusal(sendAction(admin!, approved, "publish"))).toBe("VALIDATION_FAILED, bundledCourses.0 INVALID_FORMAT");
    await act(admin!, withdrawn, "publish");
    await act(admin!, approved, "publish");
  });

  it("hides a bundle while one of its courses is not public, and says which", async () => {
    const [part, other] = [await publishCourse(owner!, admin!, courseLike(slug())), await publishCourse(owner!, admin!, courseLike(slug()))];
    const address = slug();
    const bundle = await publishCourse(owner!, admin!, courseLike(address, { type: "bundle", modules: [], bundledCourses: [part.id, other.id] }));
    expect(await isPublic(address)).toBe(true);
    const withdrawn = await act(admin!, part, "withdraw");
    expect(await isPublic(address)).toBe(false);
    expect((await managed(owner!, bundle.id)).missingCourses).toEqual([part.id]);
    await act(admin!, withdrawn, "publish");
    expect(await isPublic(address)).toBe(true);
    expect((await managed(owner!, bundle.id)).missingCourses).toEqual([]);
  });
});

describe("a schedule", () => {
  it("opens at its own moment, at midnight in Hong Kong too", async () => {
    const address = slug();
    const scheduled = await publishCourse(owner!, admin!, courseLike(address), { publishAt: "2098-12-31T16:00:00Z" });
    expect(scheduled).toMatchObject({ working: { state: "scheduled" }, live: null, slugFixed: false, canEdit: false, actions: ["takeBack", "publish"] });
    const [{ local }] = (await server.sql("select to_char(public_from at time zone 'Asia/Hong_Kong', 'YYYY-MM-DD HH24:MI') as local from app.course_versions where course_id = $1", [scheduled.id])) as [{ local: string }];
    expect(local).toBe("2099-01-01 00:00");
    // A real clock, with nothing in between.
    const soon = await act(admin!, scheduled, "publish", { publishAt: new Date(Date.now() + 1500).toISOString() });
    expect(await isPublic(address)).toBe(false);
    expect(soon.working?.state).toBe("scheduled");
    await expect.poll(() => isPublic(address), { timeout: 5000 }).toBe(true);
  });

  it("counts a time in the past as now", async () => {
    const before = Date.now();
    const { live } = await publishCourse(owner!, admin!, courseLike(slug()), { publishAt: "2020-01-01T00:00:00Z" });
    expect(new Date(live!.since).getTime()).toBeGreaterThan(before - 5000);
  });

  it("can be taken back, and the address is then free to change", async () => {
    const scheduled = await publishCourse(owner!, admin!, courseLike(slug()), { publishAt: "2099-01-01T00:00:00Z" });
    const taken = await act(admin!, scheduled, "takeBack");
    expect(taken.working).toEqual({ number: 1, state: "approved", publishAt: null });
    await save(owner!, taken, { ...taken.content, slug: slug() });
  });
});

describe("a withdrawn course", () => {
  it("disappears at once with its schedule, and returns without a new approval", async () => {
    const address = slug();
    const first = await publishCourse(owner!, admin!, courseLike(address));
    const next = await act(owner!, await save(owner!, first, { ...first.content, examYear: 2028 }), "submit");
    const scheduled = await act(admin!, await act(admin!, next, "approve"), "publish", { publishAt: "2099-01-01T00:00:00Z" });
    const withdrawn = await act(admin!, scheduled, "withdraw", { note: "A made-up reason" });
    expect(withdrawn).toMatchObject({ working: { number: 2, state: "approved" }, live: { number: 1, state: "withdrawn" }, history: [{ action: "withdraw", number: 1, note: "A made-up reason" }, {}, {}, {}, {}, {}, {}] });
    expect(await isPublic(address)).toBe(false);
    expect(await act(admin!, withdrawn, "publish")).toMatchObject({ working: null, live: { number: 2, state: "published" } });
    expect(await isPublic(address)).toBe(true);
  });

  it("can return as the same version, now or later", async () => {
    const address = slug();
    const published = await publishCourse(owner!, admin!, courseLike(address));
    const withdrawn = await act(admin!, published, "withdraw");
    const later = await act(admin!, withdrawn, "publish", { publishAt: "2099-01-01T00:00:00Z" });
    expect(later).toMatchObject({ working: { state: "scheduled" }, live: { state: "withdrawn" }, content: published.content });
    expect(await isPublic(address)).toBe(false);
    await letTimePass(published.id);
    expect(await isPublic(address)).toBe(true);
    const back = await act(admin!, await act(admin!, later, "withdraw"), "publish");
    expect(back).toMatchObject({ working: null, live: { state: "published" } });
    expect(await isPublic(address)).toBe(true);
  });

  it("keeps its address for ever", async () => {
    const published = await publishCourse(owner!, admin!, courseLike(slug()));
    const body = { version: published.version, content: { ...published.content, slug: slug() } };
    expect(await refusal(owner!.browser.send("PUT /managed-courses/[id]/draft", body, { id: published.id }))).toBe("VALIDATION_FAILED, slug INVALID_FORMAT");
  });

  it("can be archived, and then only be brought back", async () => {
    const published = await publishCourse(owner!, admin!, courseLike(slug()));
    expect(await refusal(sendAction(owner!, published, "archive"))).toBe("CONFLICT");
    const archived = await act(owner!, await act(admin!, published, "withdraw"), "archive");
    expect(archived).toMatchObject({ archived: true, canEdit: false, actions: ["unarchive"] });
    expect(await refusal(sendAction(admin!, archived, "publish"))).toBe("CONFLICT");
    const body = { version: archived.version, content: published.content };
    expect(await refusal(owner!.browser.send("PUT /managed-courses/[id]/draft", body, { id: published.id }))).toBe("CONFLICT");
    expect((await act(owner!, archived, "unarchive")).archived).toBe(false);
  });
});

describe("the lists of courses", () => {
  it("show a tutor their own and a Super admin all, filtered and in pages", async () => {
    const mine = await staffMember(server, "lists@example.invalid", "tutor");
    const [first, second, third] = [await draft(mine, courseLike(slug())), await draft(mine, courseLike(slug())), await draft(mine, courseLike(slug()))];
    await act(mine, second!, "submit");
    await act(mine, third!, "archive");
    const list = (person: Staff, query: string) => read(managedCoursesResponseSchema, person.browser, "GET /managed-courses", undefined, { query });
    const ids = async (person: Staff, query: string) => (await list(person, query)).items.map(({ id }) => id);
    expect(await ids(mine, "?view=own")).toEqual([second!.id, first!.id]);
    expect(await ids(mine, "?view=own&working=inReview")).toEqual([second!.id]);
    expect(await ids(mine, "?view=own&archived=true")).toEqual([third!.id]);
    expect(await ids(mine, "?view=own&live=published")).toEqual([]);
    expect(await ids(otherTutor!, "?view=own&limit=100")).not.toContain(first!.id);
    expect(await ids(admin!, "?view=all&limit=100")).toContain(first!.id);
    expect(await ids(both!, "?view=own&limit=100")).not.toContain(first!.id);
    expect(await refusal(mine.browser.send("GET /managed-courses", undefined, { query: "?view=all" }))).toBe("FORBIDDEN");
    expect(await refusal(admin!.browser.send("GET /managed-courses", undefined, { query: "?view=own" }))).toBe("FORBIDDEN");

    const page = await list(mine, "?view=own&limit=1");
    expect(await ids(mine, `?view=own&limit=1&cursor=${page.nextCursor}`)).toEqual([first!.id]);
    for (const cursor of [`${page.nextCursor}&working=draft`, "made-up", "bnVsbA"]) {
      expect(await refusal(mine.browser.send("GET /managed-courses", undefined, { query: `?view=own&cursor=${cursor}` }))).toBe("VALIDATION_FAILED, cursor INVALID_FORMAT");
    }
  });
});

describe("a preview", () => {
  it("shows the draft in one language, and names what is missing", async () => {
    const course = await draft(owner!, courseLike(slug()));
    const preview = (person: Staff) => read(courseDetailSchema, person.browser, "GET /managed-courses/[id]/preview", undefined, { id: course.id, query: "?locale=zh-HK" });
    expect(await preview(owner!)).toMatchObject({ title: "中六代數示例課程", totalMinutes: 135, lessonCount: 3, subject: { name: "數學" } });
    expect(await preview(admin!)).toEqual(await preview(owner!));
    await save(owner!, course, { ...course.content, summary: { en: "", "zh-HK": "" } });
    const refused = owner!.browser.send("GET /managed-courses/[id]/preview", undefined, { id: course.id, query: "?locale=en" });
    expect(await refusal(refused)).toBe("VALIDATION_FAILED, summary.en REQUIRED, summary.zh-HK REQUIRED");
  });
});

describe("subjects", () => {
  it("start as the twelve in the agreement, with levels that nobody has reviewed", async () => {
    const { items } = await read(managedSubjectsResponseSchema, owner!.browser, "GET /admin/subjects");
    expect(items).toHaveLength(12);
    expect(items.every(({ levelsReviewed, hidden }) => !levelsReviewed && !hidden)).toBe(true);
    expect(items[0]).toMatchObject({ key: "english-language", name: { en: "English Language", "zh-HK": "英國語文" }, resultLevels: ["5**", "5*", "5", "4", "3", "2", "1", "U"] });
    expect(items[11]!.resultLevels).toEqual(["Attained", "Not attained"]);
  });

  it("are changed by a Super admin, once for each version", async () => {
    const parts = { key: "physics" };
    const { items } = await read(managedSubjectsResponseSchema, admin!.browser, "GET /admin/subjects");
    const { version, name, resultLevels, hidden, order } = items.find(({ key }) => key === "physics")!;
    const change = { version, name, resultLevels, hidden, order, levelsReviewed: true };
    const send = (body: object, person = admin!, where: Record<string, string> = parts) => person.browser.send("PUT /admin/subjects/[key]", body, { parts: where });
    expect(await refusal(send(change, owner!))).toBe("FORBIDDEN");
    expect(managedSubjectSchema.parse(await (await send(change)).json())).toMatchObject({ version: 2, levelsReviewed: true });
    expect(await lastAudit()).toMatchObject({ action: "subject.changed", record_key: "physics", record_number: 2 });
    // The first reply may have been lost.
    expect(managedSubjectSchema.parse(await (await send(change)).json()).version).toBe(2);
    expect(await refusal(send({ ...change, hidden: true }))).toBe("CONFLICT");
    for (const key of ["astrology", "%00", "%E0%A4%A"]) expect(await refusal(send(change, admin!, { key }))).toBe("NOT_FOUND");
  });
});

describe("the actions offered", () => {
  it("are exactly those that work", async () => {
    // Every action, by an owner and by an approver, on a course in every state.
    const all: CourseAction[] = ["submit", "takeBack", "approve", "return", "publish", "withdraw", "archive", "unarchive"];
    const make = {
      draft: () => draft(owner!, courseLike(slug())),
      inReview: async () => act(owner!, await make.draft(), "submit"),
      approved: async () => act(admin!, await make.inReview(), "approve"),
      scheduled: async () => act(admin!, await make.approved(), "publish", { publishAt: "2099-01-01T00:00:00Z" }),
      published: async () => act(admin!, await make.approved(), "publish"),
      withdrawn: async () => act(admin!, await make.published(), "withdraw"),
    };
    for (const state of Object.keys(make) as (keyof typeof make)[]) {
      for (const person of [owner!, admin!]) {
        const { id } = await make[state]();
        for (const action of all) {
          const course = await managed(person, id);
          const { status } = await sendAction(person, course, action, { publishAt: undefined, ...(action === "publish" ? { publishAt: null } : {}) });
          expect(`${state} ${action} ${status === 200}`).toBe(`${state} ${action} ${course.actions.includes(action)}`);
          if (status === 200) break;
        }
      }
    }
  });
});
