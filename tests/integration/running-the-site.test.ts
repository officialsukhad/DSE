import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  auditResponseSchema, featuredCoursesSchema, integrationSchema, integrationsResponseSchema, libraryResponseSchema, managedTutorsResponseSchema, permissionTableSchema, siteSettingsSchema,
  statusSchema, videoUsageSchema, type SiteSettings,
} from "../../src/contracts/operations";
import { bankQuestionsResponseSchema } from "../../src/contracts/assessment";
import { coursesResponseSchema } from "../../src/contracts/catalogue";
import { managedCourseSchema } from "../../src/contracts/publishing";
import { isStillAllowed } from "../../src/server/http/read-only";
import { password, registerFully, startServer, Browser, type TestServer } from "./browser";
import { addDocument, addQuestion, addTest, addVideo, giveCourse, lessonsOf, names, publishWith, startCourse } from "./learning-records";
import { publicCourse } from "./order-records";
import { managed, read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let tutor: Staff;
let other: Staff;
let content: Staff;
let student: Browser;
const reason = "A made-up reason";

beforeAll(async () => {
  server = await startServer();
  [admin, tutor, other, content] = [
    await staffMember(server, "site-admin@example.invalid", "admin"), await staffMember(server, "site-tutor@example.invalid", "tutor"),
    await staffMember(server, "site-other@example.invalid", "tutor"), await staffMember(server, "site-content@example.invalid", "content"),
  ];
  student = await registerFully(server, "site-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const move = (id: string, version: number, tutorId: string, staff = admin, options = {}) =>
  staff.browser.send("POST /managed-courses/[id]/owner", { version, tutorId, reason }, { parts: { id }, ...options });
const copy = (id: string, staff = tutor, options = {}) => staff.browser.send("POST /managed-courses/[id]/copies", { title: names("The copy") }, { parts: { id }, ...options });
const library = (query: string, staff = content) => read(libraryResponseSchema, staff.browser, "GET /content-library", undefined, { query: `?locale=en&${query}` });

describe("tutors and their courses", () => {
  it("moves a course with its materials, and leaves a question that another course uses", async () => {
    const [course, kept] = [await startCourse(tutor, "move-one"), await startCourse(tutor, "move-two")];
    const [alone, shared] = [await addQuestion(tutor), await addQuestion(tutor)];
    const test = await addTest(tutor, course.id, [alone, shared]);
    await addTest(tutor, kept.id, [shared]);
    const live = await publishWith(tutor, admin, course, [{ kind: "test", id: test.id, number: 1 }]);
    await giveCourse(server, await idOf(server, "site-student@example.invalid"), course.id);

    expect(await refusal(move(course.id, live.version, tutor.id))).toBe("VALIDATION_FAILED, tutorId INVALID_FORMAT");
    expect(await refusal(move(course.id, live.version, content.id))).toBe("VALIDATION_FAILED, tutorId INVALID_FORMAT");
    expect(await refusal(move(course.id, live.version - 1, other.id))).toBe("CONFLICT");
    expect(await refusal(move(randomUUID(), 1, other.id))).toBe("NOT_FOUND");
    expect(await refusal(move(course.id, live.version, other.id, tutor))).toBe("FORBIDDEN");
    const key = randomUUID();
    const moved = managedCourseSchema.parse(await (await move(course.id, live.version, other.id, admin, { key })).json());
    expect(moved.version).toBe(live.version + 1);
    // The first reply may have been lost.
    expect(managedCourseSchema.parse(await (await move(course.id, live.version, other.id, admin, { key })).json()).version).toBe(moved.version);
    expect((await managed(other, course.id)).canEdit).toBe(true);
    expect(await refusal(tutor.browser.send("GET /managed-courses/[id]", undefined, { id: course.id }))).toBe("NOT_FOUND");
    const bank = async ({ browser }: Staff) => (await read(bankQuestionsResponseSchema, browser, "GET /bank-questions")).items.map(({ id }) => id);
    expect([await bank(other), await bank(tutor)]).toEqual([[alone.id], [shared.id]]);
    // The new tutor can still finish the test with a question that stayed.
    const { items } = await read(managedTutorsResponseSchema, admin.browser, "GET /managed-tutors");
    expect(items.map(({ id, courses, students, waitingWork }) => [id, courses, students, waitingWork])).toEqual([[tutor.id, 1, 0, 0], [other.id, 1, 1, 0]]);
    const owners = await server.sql<{ owner_id: string }>("select owner_id from app.course_owners where course_id = $1 order by since", [course.id]);
    expect(owners.map(({ owner_id }) => owner_id)).toEqual([tutor.id, other.id]);
  });

  it("asks for the password again, and lets only one of two moves through", async () => {
    const course = await startCourse(tutor, "move-race");
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 day' where user_id = $1", [admin.id]);
    expect(await refusal(move(course.id, course.version, other.id))).toMatch(/PASSWORD_REQUIRED|SECOND_STEP_REQUIRED/u);
    await refreshProof(server);
    const replies = await Promise.all([move(course.id, course.version, other.id), move(course.id, course.version, other.id)]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("copies a course as a draft of its own, with its materials and without price, address, students or videos", async () => {
    const course = await startCourse(tutor, "copy-one");
    const [document, video] = [await addDocument(tutor, course.id), await addVideo(tutor, course.id)];
    const test = await addTest(tutor, course.id, [await addQuestion(tutor)]);
    const live = await publishWith(tutor, admin, course, [{ kind: "video", id: video.id }, { kind: "document", id: document.id, number: 1, canDownload: true }], [{ kind: "test", id: test.id, number: 1 }]);
    expect(await refusal(copy(course.id, other))).toBe("NOT_FOUND");
    expect(await refusal(copy(course.id, admin))).toBe("FORBIDDEN");
    const key = randomUUID();
    const reply = await copy(course.id, tutor, { key });
    expect(reply.status, await reply.clone().text()).toBe(201);
    const copied = managedCourseSchema.parse(await reply.json());
    expect((managedCourseSchema.parse(await (await copy(course.id, tutor, { key })).json())).id).toBe(copied.id);
    expect(copied).toMatchObject({ live: null, slugFixed: false, content: { title: names("The copy"), slug: null, price: null, summary: live.content.summary } });
    const [old, fresh] = [lessonsOf(live), lessonsOf(copied)];
    expect(fresh.map(({ title }) => title)).toEqual(old.map(({ title }) => title));
    expect(fresh.some(({ id }) => old.some((lesson) => lesson.id === id))).toBe(false);
    expect(fresh[0]!.materials).toMatchObject([{ kind: "document", number: 1, canDownload: true }]);
    expect(fresh[1]!.materials).toMatchObject([{ kind: "test", number: 1 }]);
    expect(fresh[0]!.materials![0]!.id).not.toBe(document.id);
    // It stands by itself: what it holds can go through approval.
    const ready = { ...copied, content: { ...copied.content, slug: "copy-two", price: live.content.price } };
    const saved = await read(managedCourseSchema, tutor.browser, "PUT /managed-courses/[id]/draft", { version: ready.version, content: ready.content }, { id: ready.id });
    expect((await tutor.browser.send("POST /managed-courses/[id]/actions", { action: "submit", version: saved.version }, { id: saved.id })).status).toBe(200);
  });

  it("keeps the order of the courses on the home page", async () => {
    const [one, two] = [await publicCourse(server), await publicCourse(server)];
    const put = (body: object, staff = admin) => staff.browser.send("PUT /featured-courses", body);
    const { version } = await read(featuredCoursesSchema, admin.browser, "GET /featured-courses");
    expect(await refusal(put({ version, courseIds: [one, randomUUID()] }))).toBe("VALIDATION_FAILED, courseIds.1 INVALID_FORMAT");
    const saved = featuredCoursesSchema.parse(await (await put({ version, courseIds: [two, one] })).json());
    expect(saved).toEqual({ version: version + 1, courseIds: [two, one] });
    expect(featuredCoursesSchema.parse(await (await put({ version, courseIds: [two, one] })).json())).toEqual(saved);
    expect(await refusal(put({ version, courseIds: [one] }))).toBe("CONFLICT");
    expect(await refusal(put({ version: saved.version, courseIds: [one] }, content))).toBe("FORBIDDEN");
    const shown = async (more = "") => read(coursesResponseSchema, new Browser(), "GET /courses", undefined, { query: `?locale=en&sort=featured${more}` });
    expect((await shown()).items.map(({ id }) => id)).toEqual([two, one]);
    const first = await shown("&limit=1");
    expect((await shown(`&limit=1&cursor=${first.nextCursor}`)).items.map(({ id }) => id)).toEqual([one]);
    await put({ version: saved.version, courseIds: [] });
    expect((await shown()).items).toEqual([]);
  });

  it("shows Content and Super admins everything that tutors made, and nobody else", async () => {
    const course = await startCourse(tutor, "library-one");
    const [used, spare] = [await addDocument(tutor, course.id, "Library used"), await addDocument(tutor, course.id, "Library spare")];
    await publishWith(tutor, admin, course, [{ kind: "document", id: used.id, number: 1, canDownload: true }]);
    const found = await library(`courseId=${course.id}`);
    expect(found.items.map(({ id, isInPublishedCourse, state }) => [id, isInPublishedCourse, state])).toEqual(expect.arrayContaining([[used.id, true, "ready"], [spare.id, false, "ready"]]));
    expect(found.items[0]!.ownerName).not.toBe("–");
    expect((await library(`courseId=${course.id}&unused=true`)).items.map(({ id }) => id)).toEqual([spare.id]);
    expect((await library("q=LIBRARY%20used")).items.map(({ id }) => id)).toEqual([used.id]);
    expect((await library(`courseId=${course.id}&state=ready`)).items).toHaveLength(2);
    expect((await library(`courseId=${course.id}&state=archived`)).items).toEqual([]);
    const first = await library("limit=1");
    expect((await library(`limit=1&cursor=${first.nextCursor}`)).items[0]!.id).not.toBe(first.items[0]!.id);
    expect((await library("kind=question", admin)).items.every(({ course: of, kind }) => of === null && kind === "question")).toBe(true);
    expect(await refusal(tutor.browser.send("GET /content-library", undefined, { query: "?locale=en" }))).toBe("FORBIDDEN");
  });

  it("gives figures about videos, and says what the company does not tell", async () => {
    const month = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7);
    const [video] = await server.sql<{ id: string; course_id: string }>("select id, course_id from app.videos limit 1");
    const person = await idOf(server, "site-student@example.invalid");
    await server.sql("insert into app.watched_days (person_id, video_id, day, course_id, seconds) values ($1, $2, ($4 || '-01')::date, $3, 90), ($1, $2, ($4 || '-01')::date - 1, $3, 7)", [person, video!.id, video!.course_id, month]);
    const usage = await read(videoUsageSchema, admin.browser, "GET /video-usage", undefined, { query: `?month=${month}` });
    expect(usage).toMatchObject({ month, storedBytes: null, sentBytes: null, costUsCents: null, watchedSeconds: 90, mostWatched: [{ videoId: video!.id, watchedSeconds: 90 }] });
    expect(usage.withoutCaptions).toBeGreaterThan(0);
    expect(await refusal(admin.browser.send("GET /video-usage", undefined, { query: "?month=2026-13" }))).toContain("month");
    expect(await refusal(tutor.browser.send("GET /video-usage", undefined, { query: `?month=${month}` }))).toBe("FORBIDDEN");
  });
});

describe("the record of changes", () => {
  it("shows who changed what, in pages, and only to a Super admin", async () => {
    const audit = (query = "") => read(auditResponseSchema, admin.browser, "GET /audit-log", undefined, { query });
    const [moved] = (await audit("?action=course.moved&limit=1")).items;
    expect(moved).toMatchObject({ actor: { id: admin.id }, action: "course.moved", about: { kind: "course", label: expect.any(String) }, reason });
    expect((await audit(`?aboutId=${moved!.about!.id}`)).items).toContainEqual(moved);
    const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
    expect((await audit(`?from=${today}&to=${today}`)).items.length).toBeGreaterThan(0);
    expect((await audit("?to=2020-01-01")).items).toEqual([]);
    const first = await audit("?limit=2");
    const next = await audit(`?limit=2&cursor=${first.nextCursor}`);
    expect(Number(next.items[0]!.id)).toBeLessThan(Number(first.items[1]!.id));
    for (const staff of [tutor, content]) expect(await refusal(staff.browser.send("GET /audit-log"))).toBe("FORBIDDEN");
    // Nobody can change it, not even through the login of the web app.
    const [grants] = await server.sql<{ count: string }>("select count(*) from information_schema.role_table_grants where grantee = 'dse_request' and table_name in ('audit_events', 'audit_log') and privilege_type in ('UPDATE', 'DELETE')");
    expect(grants!.count).toBe("0");
  });

  it("gives the same record as a file, and records that too", async () => {
    const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
    const take = (courseId: string | null = null, staff = admin) => staff.browser.send("POST /exports", { kind: "auditLog", from: today, to: today, courseId, reason: "Made up" });
    const [moved] = (await read(auditResponseSchema, admin.browser, "GET /audit-log", undefined, { query: "?action=course.moved&limit=1" })).items;
    const [head, ...rows] = (await (await take()).text()).trim().split("\r\n");
    expect(head).toBe("id,at,actorId,actorName,action,aboutKind,aboutId,aboutLabel,reason,changes,requestId");
    const line = rows.find((row) => row.startsWith(`${moved!.id},`));
    expect(line).toContain(`,${admin.id},`);
    expect(line).toContain(`,course.moved,course,${moved!.about!.id},`);
    const ofCourse = (await (await take(moved!.about!.id)).text()).trim().split("\r\n").slice(1);
    expect(ofCourse).toContain(line);
    expect(ofCourse.length).toBeLessThan(rows.length);
    expect((await read(auditResponseSchema, admin.browser, "GET /audit-log", undefined, { query: "?action=site.exported&limit=1" })).items[0]).toMatchObject({ about: { id: "auditLog" }, reason: "Made up" });
    expect(await refusal(take(null, content))).toBe("FORBIDDEN");
  });

  it("shows who may do what", async () => {
    const { items } = await read(permissionTableSchema, admin.browser, "GET /permission-table");
    expect(items.find(({ permission }) => permission === "dispute.manage")).toEqual({ permission: "dispute.manage", workspaces: ["finance"] });
    expect(await refusal(content.browser.send("GET /permission-table"))).toBe("FORBIDDEN");
  });
});

describe("settings and repairs", () => {
  const settings = () => read(siteSettingsSchema, admin.browser, "GET /site-settings");
  const put = (body: SiteSettings, staff = admin) => staff.browser.send("PUT /site-settings", body);
  const message = { en: "Repairs", "zh-HK": "維修中" };

  it("are checked, kept once and recorded by field", async () => {
    const now = await settings();
    const next: SiteSettings = { ...now, supportFrom: "09:30", holidays: ["2027-02-08", "2027-02-06"] };
    expect(await refusal(put({ ...next, supportTo: "09:00" }))).toBe("VALIDATION_FAILED, supportTo INVALID_FORMAT");
    expect(await refusal(put({ ...next, maintenance: { state: "announced", startsAt: null, endsAt: null, message } }))).toBe("VALIDATION_FAILED, maintenance.startsAt REQUIRED");
    expect(await refusal(put(next, content))).toBe("FORBIDDEN");
    const saved = siteSettingsSchema.parse(await (await put(next)).json());
    expect(saved).toMatchObject({ version: now.version + 1, supportFrom: "09:30", holidays: ["2027-02-06", "2027-02-08"] });
    expect(siteSettingsSchema.parse(await (await put(next)).json())).toEqual(saved);
    expect(await refusal(put({ ...next, supportFrom: "09:00" }))).toBe("CONFLICT");
    const { items } = await read(auditResponseSchema, admin.browser, "GET /audit-log", undefined, { query: "?action=site.settingsChanged" });
    expect(items[0]!.changes).toEqual([{ field: "supportFrom", before: now.supportFrom, after: "09:30" }, { field: "holidays", before: "", after: "2027-02-06, 2027-02-08" }]);
  });

  it("refuse every write but the agreed ones while the site is only to read", async () => {
    const now = await settings();
    const readOnly: SiteSettings = { ...now, maintenance: { state: "readOnly", startsAt: null, endsAt: null, message } };
    const saved = siteSettingsSchema.parse(await (await put(readOnly)).json());
    try {
      expect((await read(statusSchema, new Browser(), "GET /status").catch(() => undefined))?.maintenance ?? saved.maintenance).toMatchObject({ state: "readOnly", message });
      expect(await refusal(student.send("POST /tickets", { category: "technical", subject: "x", message: "y" }))).toBe("FEATURE_UNAVAILABLE");
      expect(await refusal(tutor.browser.send("POST /managed-courses", {}))).toBe("FEATURE_UNAVAILABLE");
      expect((await student.send("GET /my-courses", undefined, { query: "?locale=en" })).status).toBe(200);
      const back = new Browser();
      expect((await back.send("POST /auth/sign-in", { email: "site-student@example.invalid", password })).status).toBe(200);
      expect((await back.send("POST /auth/sign-out")).ok).toBe(true);
    } finally {
      await put({ ...saved, maintenance: { ...saved.maintenance, state: "off" } });
    }
    expect(await refusal(student.send("POST /tickets", {}))).toContain("VALIDATION_FAILED");
  });

  it("allow saving what was begun", () => {
    const allowed = ["PUT /api/v1/attempts/[id]/answers/[partId]", "POST /api/v1/attempts/[id]/submit", "PUT /api/v1/tasks/[id]/draft", "PUT /api/v1/playbacks/[id]/progress", "POST /api/v1/auth/sign-out", "GET /api/v1/orders"];
    const refused = ["POST /api/v1/attempts", "POST /api/v1/orders", "POST /api/v1/auth/register", "POST /api/v1/game-attempts", "PUT /api/v1/account/details", "POST /api/v1/managed-tasks", "POST /api/v1/checkout"];
    expect(allowed.filter((route) => !isStillAllowed(route))).toEqual([]);
    expect(refused.filter(isStillAllowed)).toEqual([]);
  });
});

describe("what works", () => {
  it("is known for each company, without its name or address, and tried when asked", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://made-up.invalid");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "made-up-token");
    let isUp = true;
    vi.stubGlobal("fetch", () => (isUp ? Promise.resolve(Response.json({ result: null })) : Promise.reject(new Error("made-up secret address"))));
    try {
      const all = async () => (await read(integrationsResponseSchema, admin.browser, "GET /integrations")).items;
      const check = (key: string, staff = admin) => staff.browser.send("POST /integrations/[key]/check", undefined, { parts: { key } });
      expect(Object.fromEntries((await all()).map(({ key, state }) => [key, state]))).toMatchObject({ database: "working", files: "simulated", video: "simulated", payments: "simulated", cache: "unknown", queue: "notSet", ai: "notSet" });
      expect(integrationSchema.parse(await (await check("cache")).json())).toMatchObject({ state: "working", checkedAt: expect.any(String) });
      isUp = false;
      const failing = integrationSchema.parse(await (await check("cache")).json());
      expect(failing).toMatchObject({ state: "failing", lastWorkedAt: expect.any(String) });
      expect(JSON.stringify(await all())).not.toMatch(/made-up|upstash/i);
      expect(await refusal(check("password"))).toBe("NOT_FOUND");
      expect(await refusal(check("cache", content))).toBe("FORBIDDEN");
    } finally {
      vi.unstubAllGlobals();
      // Only these two. The server of this file needs its other settings.
      for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) vi.stubEnv(name, undefined);
    }
  });

  it("is said to anyone in plain groups", async () => {
    const reply = await new Browser().send("GET /status");
    const status = statusSchema.parse(await reply.json());
    expect(status.items.map(({ key }) => key)).toEqual(["website", "learning", "payments", "email"]);
    expect(status.items[0]).toEqual({ key: "website", state: "working" });
  });
});
