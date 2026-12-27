import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { feedbackResponseSchema, feedbackSchema, managedFeedbackResponseSchema, policyChangesResponseSchema, tutorRatingsResponseSchema } from "../../src/contracts/requests";
import { contentDrafts } from "../support/catalogue-examples";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { addDocument, giveCourse, lessonsOf, names, publishWith, startCourse, takeCourse } from "./learning-records";
import { actOnItem, readItem, read, refreshProof, refusal, saveItem, sendItemAction, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let support: Staff;
let content: Staff;
let tutor: Staff;
let otherTutor: Staff;
let student: Browser;
let person: string;
let other: Browser;
let course: ManagedCourse;
let documentId: string;
const query = "?locale=en";

beforeAll(async () => {
  server = await startServer();
  [admin, support, content, tutor, otherTutor] = [
    await staffMember(server, "feedback-admin@example.invalid", "admin"), await staffMember(server, "feedback-support@example.invalid", "support"),
    await staffMember(server, "feedback-content@example.invalid", "content"), await staffMember(server, "feedback-tutor@example.invalid", "tutor"),
    await staffMember(server, "feedback-other@example.invalid", "tutor"),
  ];
  [student, other] = [await registerFully(server, "feedback-student@example.invalid"), await registerFully(server, "feedback-else@example.invalid")];
  person = await idOf(server, "feedback-student@example.invalid");
  const started = await startCourse(tutor, "feedback-course");
  const document = await addDocument(tutor, started.id);
  documentId = document.id;
  course = await publishWith(tutor, admin, started, [{ kind: "document", id: document.id, number: 1, canDownload: false }]);
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const inDays = (days: number, more = 0) => new Date(Date.now() + days * 86_400_000 + more).toISOString();
const lesson = () => ({ kind: "lesson", courseId: course.id, lessonId: lessonsOf(course)[0]!.id });
const mistake = (about: object = lesson(), changes: object = {}) => ({ id: randomUUID(), kind: "contentMistake", about, message: "The sign in step 2 is wrong", stars: null, ...changes });
const send = (body: object, browser = student) => browser.send("POST /feedback", body);
const managed = async ({ browser }: Staff, more = "") => (await read(managedFeedbackResponseSchema, browser, "GET /managed-feedback", undefined, { query: `${query}&limit=100${more}` })).items;

describe("feedback", () => {
  it("is only about what this person can open, and is saved once", async () => {
    for (const about of [lesson(), { kind: "document", documentId, page: 2 }]) expect(await refusal(send(mistake(about)))).toBe("VALIDATION_FAILED, about INVALID_FORMAT");
    await giveCourse(server, person, course.id);
    const body = mistake();
    const replies = await Promise.all([send(body), send(body)]);
    expect(replies.map(({ status }) => status)).toEqual([201, 201]);
    expect((await send(mistake({ kind: "document", documentId, page: 2 }))).status).toBe(201);
    expect(await refusal(send({ ...body, message: "Another" }))).toBe("CONFLICT");
    expect(await refusal(send(body, other))).toBe("CONFLICT");
    expect(await refusal(send(mistake({ kind: "question", attemptId: randomUUID(), questionId: randomUUID() })))).toBe("VALIDATION_FAILED, about INVALID_FORMAT");
    expect(await refusal(send(mistake({ kind: "none" })))).toBe("VALIDATION_FAILED, about INVALID_FORMAT");
    expect((await read(feedbackResponseSchema, student, "GET /feedback")).items).toHaveLength(2);
    expect((await read(feedbackResponseSchema, other, "GET /feedback")).items).toEqual([]);
  });

  it("reaches those who handle it, and a tutor never learns who wrote it", async () => {
    await send({ id: randomUUID(), kind: "suggestion", about: { kind: "none" }, message: "A darker page, please", stars: null });
    await send({ id: randomUUID(), kind: "problem", about: { kind: "none" }, message: "The page was empty", stars: null });
    const kinds = async (staff: Staff) => [...new Set((await managed(staff)).map(({ kind }) => kind))].sort();
    expect(await Promise.all([kinds(support), kinds(content), kinds(tutor), kinds(otherTutor)])).toEqual([["contentMistake", "problem", "suggestion"], ["contentMistake", "suggestion"], ["contentMistake"], []]);
    const seen = (await managed(tutor)).find(({ about }) => about.kind === "lesson")!;
    expect(seen).toMatchObject({ title: lessonsOf(course)[0]!.title.en, studentName: null, state: "open", version: 1 });
    expect((await managed(support, `&courseId=${course.id}`))[0]!.studentName).toEqual(expect.any(String));
    expect(await refusal(student.send("GET /managed-feedback", undefined, { query }))).toBe("FORBIDDEN");

    const answer = (staff: Staff, version: number, state = "done") => staff.browser.send("POST /managed-feedback/[id]/answer", { version, state, answer: "Thank you, it is right now." }, { id: seen.id, query });
    expect(await refusal(answer(otherTutor, 1))).toBe("NOT_FOUND");
    const replies = await Promise.all([answer(tutor, 1), answer(content, 1, "declined")]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await refusal(answer(tutor, 2))).toBe("ACTION_FORBIDDEN");
    const mine = (await read(feedbackResponseSchema, student, "GET /feedback")).items.find(({ id }) => id === seen.id);
    expect(mine).toMatchObject({ answer: "Thank you, it is right now." });
    const { items } = await read(notificationsResponseSchema, student, "GET /notifications", undefined, { query });
    expect(items.filter(({ notice }) => notice.kind === "feedbackAnswered")).toMatchObject([{ notice: { feedbackId: seen.id } }]);
  });

  it("about a tutor is an average of five or more, with one rating for each student", async () => {
    const rate = (browser: Browser, stars: number) => browser.send("POST /feedback", { id: randomUUID(), kind: "tutorRating", about: { kind: "course", courseId: course.id }, message: "Only for you", stars });
    expect(await refusal(rate(other, 5))).toBe("VALIDATION_FAILED, about INVALID_FORMAT");
    expect(await refusal(send({ id: randomUUID(), kind: "tutorRating", about: lesson(), message: null, stars: 5 }))).toBe("VALIDATION_FAILED, about INVALID_FORMAT");
    expect(feedbackSchema.parse(await (await rate(student, 1)).json()).stars).toBe(1);
    await rate(student, 3);
    const ratings = async ({ browser }: Staff) => (await read(tutorRatingsResponseSchema, browser, "GET /tutor-ratings")).items;
    expect(await ratings(tutor)).toEqual([{ courseId: course.id, title: course.content.title, ratings: 1, average: null }]);
    for (const stars of [5, 5, 4, 4]) {
      const email = `feedback-rater-${randomUUID()}@example.invalid`;
      const browser = await registerFully(server, email);
      const { lineIds } = await giveCourse(server, await idOf(server, email), course.id);
      // Also after the course was taken away.
      await takeCourse(server, lineIds[0]!);
      expect((await rate(browser, stars)).status).toBe(201);
    }
    expect(await ratings(tutor)).toMatchObject([{ ratings: 5, average: 4.2 }]);
    expect(await ratings(admin)).toMatchObject([{ ratings: 5, average: 4.2 }]);
    expect(await ratings(otherTutor)).toEqual([]);
    expect((await managed(tutor)).some(({ kind }) => kind === "tutorRating")).toBe(false);
    expect((await managed(support)).some(({ kind }) => kind === "tutorRating")).toBe(false);
    expect((await managed(admin, "&kind=tutorRating"))).toHaveLength(6);
    expect(await refusal(student.send("GET /tutor-ratings"))).toBe("FORBIDDEN");
  });
});

describe("a policy that will change", () => {
  const visitor = new Browser();
  const changes = async () => (await read(policyChangesResponseSchema, visitor, "GET /policy-changes", undefined, { query })).items;
  const announce = (item: { id: string; version: number }, staff = admin, key?: string) =>
    staff.browser.send("POST /policy-changes", { itemId: item.id, version: item.version, summary: names("Shorter words") }, { key });
  const page = async () => {
    const [found] = await server.sql<{ id: string }>("select id from app.content_items where kind = 'pages' and slug = 'privacy'");
    return readItem(admin, "pages", found!.id);
  };
  const privacy = { ...contentDrafts.pages, key: "privacy" as const, title: names("Privacy") };

  it("needs 14 days, tells everyone once, and keeps what was announced", async () => {
    let item = await saveItem(admin, "pages", await page(), privacy);
    expect(await refusal(announce(item))).toBe("ACTION_FORBIDDEN");
    item = await actOnItem(admin, "pages", item, "publish", { publishAt: inDays(14, -60_000) });
    expect(await refusal(announce(item))).toBe("ACTION_FORBIDDEN");
    item = await actOnItem(admin, "pages", item, "publish", { publishAt: inDays(14, 60_000) });
    expect(await changes()).toEqual([]);
    expect(await refusal(announce(item, content))).toBe("FORBIDDEN");
    const key = randomUUID();
    expect((await Promise.all([announce(item, admin, key), announce(item, admin, key)])).map(({ status }) => status)).toEqual([204, 204]);
    expect(await refusal(announce(item))).toBe("CONFLICT");
    expect(await changes()).toMatchObject([{ key: "privacy", title: "Privacy", summary: "Shorter words" }]);
    const told = await server.sql<{ people: number; notices: number; emails: number }>(`select (select count(*)::integer from identity.users) as people,
      (select count(*)::integer from app.notifications where kind = 'policyChange') as notices, (select count(*)::integer from app.outbox where kind = 'policyChange') as emails`);
    expect(told[0]!.notices).toBe(told[0]!.people);
    expect(told[0]!.emails).toBe(told[0]!.people);

    // Neither other words nor an earlier day. Later is allowed.
    expect(await refusal(admin.browser.send("PUT /site-content/[kind]/[id]/draft", { version: item.version, content: { ...privacy, title: names("Other") } }, { parts: { kind: "pages", id: item.id } }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(sendItemAction(admin, "pages", item, "publish", { publishAt: inDays(1) }))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(sendItemAction(admin, "pages", item, "publish", { publishAt: null }))).toBe("ACTION_FORBIDDEN");
    item = await actOnItem(admin, "pages", item, "publish", { publishAt: inDays(20) });
    expect((await changes())[0]!.startsAt > inDays(19)).toBe(true);
    // Saving the same words takes it back, and then it can change and needs its own days.
    item = await saveItem(admin, "pages", item, privacy);
    expect(await changes()).toEqual([]);
    item = await saveItem(admin, "pages", item, { ...privacy, title: names("Other") });
    expect(await refusal(announce(item))).toBe("ACTION_FORBIDDEN");
  });

  it("is refused when the emails would not arrive in time", async () => {
    const item = await actOnItem(admin, "pages", await saveItem(admin, "pages", await page(), privacy), "publish", { publishAt: inDays(15) });
    // 70 a day, so 15 days are too few for 1,100 people.
    await server.sql("insert into identity.users (id, email) select gen_random_uuid(), 'crowd-' || i || '@example.invalid' from generate_series(1, 1100) i");
    expect(await refusal(announce(item))).toBe("ACTION_FORBIDDEN");
    await server.sql("delete from identity.users where email like 'crowd-%'");
    expect((await announce(item)).status).toBe(204);
  });
});
