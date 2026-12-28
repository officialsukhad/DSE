import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  documentsResponseSchema, playbackSchema, progressResponseSchema, refundUsageSchema, studentCourseSchema, studentDocumentSchema, studentHomeSchema,
  studentLessonSchema, type Playback,
} from "../../src/contracts/learning";
import type { ManagedVideo } from "../../src/contracts/materials";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { addDocument, addVideo, changeDocument, giveCourse, lessonsOf, mp4, names, publishWith, startCourse, takeCourse } from "./learning-records";
import { paidOrder } from "./order-records";
import { courseLike, read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let admin: Staff;
let finance: Staff;
let student: Browser;
let person: string;
let other: Browser;
/** A course with two lessons that show the same video, and a document. */
let course: ManagedCourse;
let video: ManagedVideo;
let documentId: string;
let line: string;
let first: string;
let second: string;
const query = "?locale=en";
const seconds = 600;

beforeAll(async () => {
  server = await startServer();
  tutor = await staffMember(server, "lesson-tutor@example.invalid", "tutor");
  admin = await staffMember(server, "lesson-admin@example.invalid", "admin");
  finance = await staffMember(server, "lesson-finance@example.invalid", "finance");
  student = await registerFully(server, "lesson-student@example.invalid");
  person = await idOf(server, "lesson-student@example.invalid");
  other = await registerFully(server, "lesson-other@example.invalid");
  await refreshProof(server);
  const started = await startCourse(tutor, "lessons", { modules: twoModules() });
  video = await addVideo(tutor, started.id, "Video", mp4(seconds));
  documentId = (await addDocument(tutor, started.id)).id;
  course = await publishWith(tutor, admin, started, [
    { kind: "document", id: documentId, number: 1, canDownload: false }, { kind: "video", id: video.id },
  ], [{ kind: "video", id: video.id }]);
  [first, second] = lessonsOf(course).map(({ id }) => id) as [string, string];
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  for (const table of ["playbacks", "video_watching", "lesson_progress", "document_reading"]) await server.sql(`delete from app.${table}`);
  await server.sql("select app.end_access(line_id) from app.course_access where withdrawn_at is null");
  line = (await giveCourse(server, person, course.id)).lineIds[0]!;
});

function twoModules() {
  const [part] = courseLike("a").modules;
  const lesson = (title: string) => ({ ...part!.lessons[0]!, id: randomUUID(), title: names(title) });
  return [
    { id: randomUUID(), title: names("One"), lessons: [lesson("First"), lesson("Second")] },
    { id: randomUUID(), title: names("Two"), lessons: [lesson("Third")] },
  ];
}

const outline = (browser = student, id = course.id) => browser.send("GET /my-courses/[courseId]", undefined, { parts: { courseId: id }, query });
const open = (lessonId = first, browser = student, courseId = course.id) =>
  browser.send("GET /my-courses/[courseId]/lessons/[lessonId]", undefined, { parts: { courseId, lessonId }, query });
const done = (isDone: boolean, lessonId = first, browser = student) =>
  browser.send("PUT /my-courses/[courseId]/lessons/[lessonId]/done", { isDone }, { parts: { courseId: course.id, lessonId } });
const press = (replaces: string | null = null, { lessonId = first, browser = student, key = randomUUID() as string } = {}) =>
  browser.send("POST /my-courses/[courseId]/lessons/[lessonId]/playback", { replaces }, { parts: { courseId: course.id, lessonId }, key });
const play = async (...given: Parameters<typeof press>): Promise<Playback> => {
  const response = await press(...given);
  expect(response.status).toBe(201);
  return playbackSchema.parse(await response.json());
};
const report = (id: string, sequence: number, positionSeconds: number, watched: [number, number][], browser = student) =>
  browser.send("PUT /playbacks/[id]/progress", { sequence, positionSeconds, watched }, { id });
const reported = async (...given: Parameters<typeof report>) => progressResponseSchema.parse(await (await report(...given)).json());
const seeLesson = async (lessonId = first) => studentLessonSchema.parse(await (await open(lessonId)).json());
const seeCourse = async () => studentCourseSchema.parse(await (await outline()).json());
/** Lets this much time pass for every playback. */
const pass = (count: number) => server.sql("update app.playbacks set started_at = started_at - $1 * interval '1 second', last_at = last_at - $1 * interval '1 second'", [count]);

describe("a course", () => {
  it("shows its outline, and goes on where the student was", async () => {
    const before = await seeCourse();
    expect(before).toMatchObject({ number: 1, state: "active", progress: { lessonsDone: 0, lessons: 3, watchedPercent: 0 }, continueWith: { id: first } });
    expect(before.modules.map(({ lessons }) => lessons.map(({ holds, state }) => [holds, state]))).toEqual([
      [[["video", "document"], "notStarted"], [["video"], "notStarted"]], [[[], "notStarted"]],
    ]);
    await open(second);
    expect((await seeCourse()).continueWith).toMatchObject({ id: second, title: "Second" });
    expect((await done(true, second)).status).toBe(204);
    const third = lessonsOf(course)[2]!.id;
    expect(await seeCourse()).toMatchObject({ progress: { lessonsDone: 1 }, continueWith: { id: third } });
    await done(true, third);
    expect((await seeCourse()).continueWith).toMatchObject({ id: first });
    await done(true, first);
    expect((await seeCourse()).continueWith).toBeNull();
    await done(false, first);
    expect(await seeCourse()).toMatchObject({ progress: { lessonsDone: 2 }, continueWith: { id: first } });
  });

  it("shows only its outline before it starts", async () => {
    await takeCourse(server, line);
    await paidOrder(server, person, [{ course: course.id, startsAt: new Date(Date.now() + 86_400_000) }]);
    expect(await seeCourse()).toMatchObject({ state: "upcoming", continueWith: null, modules: [{ title: "One" }, { title: "Two" }] });
    for (const answer of [open(), done(true), press(), student.send("GET /documents/[id]", undefined, { id: documentId, query })]) {
      expect(await refusal(answer)).toBe("NOT_FOUND");
    }
  });

  it("opens nothing for anyone else, and nothing after the access ends", async () => {
    const { playbackId } = await play();
    const requests = (browser: Browser) => [
      outline(browser), open(first, browser), done(true, first, browser), press(null, { browser }), report(playbackId, 5, 5, [], browser),
      browser.send("GET /documents/[id]", undefined, { id: documentId, query }), browser.send("PUT /documents/[id]/place", { number: 1, page: 1 }, { id: documentId }),
    ];
    for (const answer of requests(other)) expect(await refusal(answer)).toBe("NOT_FOUND");
    for (const answer of requests(tutor.browser)) expect(await refusal(answer)).toBe("ACTION_FORBIDDEN");
    for (const answer of requests(new Browser())) expect(await refusal(answer)).toBe("UNAUTHENTICATED");
    expect(await refusal(open(randomUUID()))).toBe("NOT_FOUND");
    expect(await refusal(open(first, student, randomUUID()))).toBe("NOT_FOUND");
    await takeCourse(server, line);
    for (const answer of requests(student)) expect(await refusal(answer)).toBe("NOT_FOUND");
    expect(documentsResponseSchema.parse(await (await student.send("GET /documents", undefined, { query })).json()).items).toEqual([]);
    expect(studentHomeSchema.parse(await (await student.send("GET /student-home", undefined, { query })).json()).continueWith).toEqual([]);
  });
});

describe("a lesson", () => {
  it("names what it holds, in one language, and nothing that opens it", async () => {
    const response = await open();
    const body = await response.clone().text();
    const lesson = studentLessonSchema.parse(await response.json());
    expect(lesson).toMatchObject({
      moduleTitle: "One", title: "First", state: "started", previous: null, next: { id: second },
      video: { id: video.id, title: "Video", durationSeconds: seconds, resumeAt: 0, watchedPercent: 0 },
      documents: [{ id: documentId, number: 1, pages: 3 }],
    });
    expect(body).not.toMatch(/simulated|http|fileId|reference/);
    const chinese = await student.send("GET /my-courses/[courseId]/lessons/[lessonId]", undefined, { parts: { courseId: course.id, lessonId: second }, query: "?locale=zh-HK" });
    expect(studentLessonSchema.parse(await chinese.json())).toMatchObject({ title: "Second（中文）", previous: { id: first }, documents: [] });
  });

  it("is opened once by two requests at the same moment", async () => {
    expect((await Promise.all([open(), open(), done(true)])).map(({ status }) => status)).toEqual([200, 200, 204]);
    expect((await seeLesson()).state).toBe("done");
  });
});

describe("playing", () => {
  it("starts once for each key, and gives a player for a limited time", async () => {
    const key = randomUUID();
    const playback = await play(null, { key });
    expect((await play(null, { key })).playbackId).toBe(playback.playbackId);
    expect(playback.player.kind).toBe("simulated");
    expect(Date.parse(playback.asksAgainAt) - Date.now()).toBeGreaterThan(50 * 60_000);
    expect(await refusal(press(null, { lessonId: lessonsOf(course)[2]!.id }))).toBe("NOT_FOUND");
  });

  it("joins what was watched, and cuts what cannot be true", async () => {
    const { playbackId } = await play();
    // Nobody watches ten minutes in a moment.
    expect((await reported(playbackId, 1, 600, [[0, 600]])).watchedPercent).toBeLessThanOrEqual(1);
    await pass(100);
    // 100 seconds have passed, so 200 seconds can have been watched.
    expect(await reported(playbackId, 2, 150, [[0, 60], [30, 120]])).toEqual({ watchedPercent: 20, state: "started" });
    expect(await reported(playbackId, 3, 150, [[0, 600]])).toMatchObject({ watchedPercent: 20 });
    await pass(1000);
    expect(await reported(playbackId, 4, 150, [[100, 180], [590, 9999]])).toMatchObject({ watchedPercent: 31 });
    // A copy, or one that came too late, changes nothing.
    expect(await reported(playbackId, 4, 10, [[0, 600]])).toMatchObject({ watchedPercent: 31 });
    expect(await reported(playbackId, 2, 10, [[0, 600]])).toMatchObject({ watchedPercent: 31 });
    expect((await seeLesson()).video).toMatchObject({ resumeAt: 150, watchedPercent: 31 });
    expect((await seeCourse()).progress.watchedPercent).toBe(31);
  });

  it("makes the lesson done at 90%, unless the student said that it is not", async () => {
    const { playbackId } = await play();
    await pass(1000);
    expect(await reported(playbackId, 1, 539, [[0, 539]])).toEqual({ watchedPercent: 89, state: "started" });
    expect(await reported(playbackId, 2, 600, [[539, 540]])).toEqual({ watchedPercent: 90, state: "done" });
    expect((await seeLesson()).video?.resumeAt).toBe(0);
    expect((await seeLesson(second)).state).toBe("started");
    await done(false);
    expect(await reported(playbackId, 3, 550, [[539, 560]])).toMatchObject({ state: "started" });
  });

  it("only the playback that started last moves the place, and one that goes on from it keeps that", async () => {
    const phone = await play();
    const laptop = await play();
    await pass(50);
    await reported(laptop.playbackId, 1, 300, [[290, 300]]);
    await reported(phone.playbackId, 1, 20, [[0, 20]]);
    expect((await seeLesson()).video).toMatchObject({ resumeAt: 300, watchedPercent: 5 });
    // The phone's address ends, and it asks for another.
    const again = await play(phone.playbackId);
    expect(again.resumeAt).toBe(300);
    await pass(10);
    await reported(again.playbackId, 1, 30, [[20, 30]]);
    // The one that was replaced no longer counts.
    await reported(phone.playbackId, 2, 40, [[400, 420]]);
    expect((await seeLesson()).video).toMatchObject({ resumeAt: 300, watchedPercent: 6 });
    const last = await play(laptop.playbackId);
    await reported(last.playbackId, 1, 310, []);
    expect((await seeLesson()).video?.resumeAt).toBe(310);
  });

  it("allows two at once, also when ten start at the same moment", async () => {
    const answers = await Promise.all(Array.from({ length: 10 }, () => press()));
    expect(answers.filter(({ status }) => status === 201)).toHaveLength(2);
    expect(await refusal(press())).toBe("CONFLICT");
    const [{ playbackId }] = await Promise.all(answers.filter(({ ok }) => ok).map((answer) => answer.json() as Promise<Playback>)) as [Playback];
    const next = await play(playbackId);
    expect(await refusal(press())).toBe("CONFLICT");
    // The same one cannot make room twice.
    expect(await refusal(press(playbackId))).toBe("CONFLICT");
    expect(await refusal(press(randomUUID()))).toBe("NOT_FOUND");
    await pass(61);
    await reported(next.playbackId, 1, 1, []);
    await play();
    expect(await refusal(press())).toBe("CONFLICT");
  });

  it("two reports at once lose nothing", async () => {
    const [one, two] = [await play(), await play(null, { lessonId: second })];
    await pass(300);
    await Promise.all([
      ...[0, 1, 2, 3].map((place) => report(one.playbackId, place + 1, 0, [[place * 10, place * 10 + 10]])),
      ...[4, 5, 6, 7].map((place) => report(two.playbackId, place + 1, 0, [[place * 10, place * 10 + 10]])),
    ]);
    const [{ watched }] = await server.sql<{ watched: number }>("select app.seconds_in(watched) as watched from app.video_watching") as [{ watched: number }];
    const counted = await server.sql<{ watched: number }>("select app.seconds_in(watched) as watched from app.playbacks");
    expect(watched).toBe(counted.reduce((sum, { watched: part }) => sum + part, 0));
  });
});

describe("a document", () => {
  const see = async (query = "?locale=en") => studentDocumentSchema.parse(await (await student.send("GET /documents/[id]", undefined, { id: documentId, query })).json());
  const list = async () => documentsResponseSchema.parse(await (await student.send("GET /documents", undefined, { query })).json()).items;

  it("keeps its place, and an older version for whoever opened it", async () => {
    expect(await list()).toMatchObject([{ id: documentId, number: 1, update: null }]);
    const old = await see();
    expect(old).toMatchObject({ number: 1, latest: 1, lastPage: 1, canDownload: false, update: null, lessons: [{ id: first }] });
    for (const [page, kept] of [[2, 2], [99, 3]]) {
      expect((await student.send("PUT /documents/[id]/place", { number: 1, page }, { id: documentId })).status).toBe(204);
      expect((await see()).lastPage).toBe(kept);
    }
    expect(await refusal(student.send("GET /documents/[id]", undefined, { id: documentId, query: "?locale=en&number=2" }))).toBe("NOT_FOUND");

    const { managedDocumentSchema } = await import("../../src/contracts/materials");
    const managed = await read(managedDocumentSchema, tutor.browser, "GET /managed-documents/[id]", undefined, { id: documentId });
    await changeDocument(tutor, managed);
    // Finished, but not approved.
    expect((await see()).latest).toBe(1);
    course = await publishWith(tutor, admin, course, [{ kind: "document", id: documentId, number: 2, canDownload: true }, { kind: "video", id: video.id }], [{ kind: "video", id: video.id }]);
    expect(await list()).toMatchObject([{ number: 2, update: { change: "Page 2 is new" } }]);
    expect(await see("?locale=en&number=1")).toMatchObject({ number: 1, latest: 2, lastPage: 3, update: { change: "Page 2 is new" }, fileId: old.fileId });
    expect((await student.send("GET /files/[id]/content", undefined, { id: old.fileId })).status).toBe(200);
    expect(await see()).toMatchObject({ number: 2, lastPage: 1, update: { change: "Page 2 is new" } });
    expect((await see()).update).toBeNull();
    expect(await list()).toMatchObject([{ update: null }]);

    // Someone who never opened the older one cannot.
    const otherLine = (await giveCourse(server, await idOf(server, "lesson-other@example.invalid"), course.id)).lineIds[0]!;
    expect(await refusal(other.send("GET /documents/[id]", undefined, { id: documentId, query: "?locale=en&number=1" }))).toBe("NOT_FOUND");
    expect(await refusal(other.send("PUT /documents/[id]/place", { number: 1, page: 1 }, { id: documentId }))).toBe("NOT_FOUND");
    expect(await refusal(other.send("GET /files/[id]/content", undefined, { id: old.fileId }))).toBe("NOT_FOUND");
    await takeCourse(server, otherLine);

    // Once the course no longer has the document, neither version opens.
    course = await publishWith(tutor, admin, course, [{ kind: "video", id: video.id }], [{ kind: "video", id: video.id }]);
    expect(await refusal(student.send("GET /documents/[id]", undefined, { id: documentId, query: "?locale=en&number=1" }))).toBe("NOT_FOUND");
    expect(await refusal(student.send("GET /files/[id]/content", undefined, { id: old.fileId }))).toBe("NOT_FOUND");
  });
});

describe("the first page", () => {
  it("shows real records only", async () => {
    const see = async () => studentHomeSchema.parse(await (await student.send("GET /student-home", undefined, { query })).json());
    expect(await see()).toMatchObject({ continueWith: [{ courseId: course.id, lesson: { id: first }, resumeAt: 0, lessonsDone: 0, lessons: 3 }], dueTasks: [], cardsDue: 0 });
    const { playbackId } = await play();
    await reported(playbackId, 1, 42, []);
    expect(await see()).toMatchObject({ continueWith: [{ resumeAt: 42 }] });
    expect(await refusal(tutor.browser.send("GET /student-home", undefined, { query }))).toBe("ACTION_FORBIDDEN");
  });
});

describe("usage, for a refund", () => {
  it("counts since the purchase, for people in Finance only", async () => {
    // Used under an earlier purchase.
    const earlier = await play();
    await pass(1000);
    await reported(earlier.playbackId, 1, 300, [[0, 300]]);
    await server.sql("update app.playbacks set started_at = now() - interval '1 year', last_at = now() - interval '1 year', ended_at = now()");
    await server.sql("update app.lesson_progress set last_at = now() - interval '1 year'");
    await takeCourse(server, line);
    const order = await giveCourse(server, person, course.id);
    const asked = await student.send("POST /orders/[id]/refunds", { lineIds: order.lineIds, reason: "timetable", details: null }, { id: order.id, query });
    expect(asked.status).toBeLessThan(300);
    const [{ id }] = await server.sql<{ id: string }>("select id from app.refunds where order_id = $1", [order.id]) as [{ id: string }];
    const usage = (browser: Browser, refund = id) => browser.send("GET /managed-refunds/[id]/usage", undefined, { id: refund });
    const see = async () => {
      const { placesTaken, deletedAccounts, courses } = refundUsageSchema.parse(await (await usage(finance.browser)).json());
      expect([placesTaken, deletedAccounts]).toEqual([null, null]);
      return courses;
    };
    expect(await see()).toMatchObject([{ courseId: course.id, watchedPercent: 0, lessonsOpened: 0, lessons: 3, documentsOpened: 0, testsStarted: 0, worksSubmitted: 0, lastUsedAt: null }]);
    const { playbackId } = await play();
    await server.sql("update app.orders set paid_at = paid_at - interval '1 hour' where id = $1", [order.id]);
    await pass(60);
    await reported(playbackId, 1, 60, [[0, 60]]);
    const [used] = await see();
    expect(used).toMatchObject({ watchedPercent: 10, lessonsOpened: 1 });
    expect(Date.now() - Date.parse(used!.lastUsedAt!)).toBeLessThan(10_000);
    for (const browser of [student, tutor.browser]) expect(await refusal(usage(browser))).toBe("FORBIDDEN");
    expect(await refusal(usage(finance.browser, randomUUID()))).toBe("NOT_FOUND");
  });

});

describe("the web app's login", () => {
  it("reads no table, and nothing without a person", async () => {
    const pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
    try {
      for (const table of ["lesson_progress", "playbacks", "video_watching", "document_reading"]) {
        await expect(pool.query(`select * from app.${table}`)).rejects.toMatchObject({ code: "42501" });
      }
      for (const view of ["my_videos", "my_documents", "my_lesson_documents", "my_lessons(null)"]) expect((await pool.query(`select * from app.${view}`)).rows).toEqual([]);
      for (const call of ["has_lesson(gen_random_uuid(), gen_random_uuid())", "readable_document(gen_random_uuid(), 1)", "work_used(gen_random_uuid(), gen_random_uuid(), now())"]) {
        await expect(pool.query(`select app.${call}`)).rejects.toMatchObject({ code: "42501" });
      }
      await expect(pool.query("select app.refund_usage(gen_random_uuid())")).rejects.toMatchObject({ code: "DS404" });
    } finally {
      await pool.end();
    }
  });
});
