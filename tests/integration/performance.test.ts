import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attemptSchema, mistakesResponseSchema, resultSchema } from "../../src/contracts/assessment";
import { achievementsResponseSchema, certificateCheckSchema, certificateSchema, certificatesResponseSchema, managedCertificateSchema, managedCertificatesResponseSchema } from "../../src/contracts/certificates";
import { coursePerformanceSchema, courseStudentsResponseSchema, performanceSchema, periodDetailSchema, periodsResponseSchema } from "../../src/contracts/performance";
import { playbackSchema } from "../../src/contracts/learning";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { spanBefore, spanOf } from "../../src/server/planning/periods";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { addQuestion, addTest, addVideo, giveCourse, lessonsOf, publishWith, startCourse, takeCourse } from "./learning-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let otherTutor: Staff;
let admin: Staff;
let count = 0;
const query = "?locale=en";

beforeAll(async () => {
  server = await startServer();
  [tutor, otherTutor, admin] = [
    await staffMember(server, "figures-tutor@example.invalid", "tutor"),
    await staffMember(server, "figures-other@example.invalid", "tutor"),
    await staffMember(server, "figures-admin@example.invalid", "admin"),
  ];
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("delete from identity.attempts");
});

const today = async (days = 0) => (await server.sql<{ day: string }>("select to_char(app.today_in_hong_kong() + $1::integer, 'YYYY-MM-DD') as day", [days]))[0]!.day;
interface Learner { browser: Browser; id: string }
async function learner(): Promise<Learner> {
  const email = `figures-student-${++count}@example.invalid`;
  return { browser: await registerFully(server, email), id: await idOf(server, email) };
}
async function makeCourse(): Promise<{ course: ManagedCourse; testId: string }> {
  const started = await startCourse(tutor, `figures-${++count}`);
  const { id: testId } = await addTest(tutor, started.id, [await addQuestion(tutor)]);
  const { id: videoId } = await addVideo(tutor, started.id);
  return { course: await publishWith(tutor, admin, started, [{ kind: "video", id: videoId }, { kind: "test", id: testId, number: 1 }]), testId };
}
async function takeTest({ browser }: Learner, testId: string): Promise<string> {
  const { id } = await read(attemptSchema, browser, "POST /attempts", { from: "test", testId, extraPercent: 0 }, { query });
  await read(resultSchema, browser, "POST /attempts/[id]/submit", undefined, { id, query });
  return id;
}
const finish = ({ browser }: Learner, course: ManagedCourse, lessonId: string) =>
  browser.send("PUT /my-courses/[courseId]/lessons/[lessonId]/done", { isDone: true }, { parts: { courseId: course.id, lessonId } });
const figures = ({ browser }: Learner, more = "") => read(performanceSchema, browser, "GET /performance", undefined, { query: `${query}&days=7${more}` });

describe("a student's figures", () => {
  it("come from the student's own records, and too few of them are never a percent", async () => {
    const who = await learner();
    const { course, testId } = await makeCourse();
    const { lineIds } = await giveCourse(server, who.id, course.id);
    const attemptId = await takeTest(who, testId);
    await finish(who, course, lessonsOf(course)[0]!.id);
    await who.browser.send("POST /study-sessions", { id: randomUUID(), entryId: null, subject: "mathematics", endedAt: new Date().toISOString(), seconds: 600 });
    expect(await figures(who)).toMatchObject({
      from: await today(-6), to: await today(), days: 7, watchedSeconds: 0, timedSeconds: 600, goalMinutes: null, accuracy: { state: "insufficient", of: 2, needed: 10 },
      secondsPerAnswer: null, activeDays: 1, lessonsDone: 1, testsDone: 1, tasksSubmitted: 0, mistakesAdded: 2, mistakesResolved: 0, plannedDone: 0, plannedTotal: 0,
      topics: [{ subject: "mathematics", mastery: { state: "insufficient", needed: 5 } }], courses: [{ courseId: course.id, lessonsDone: 1, lessons: lessonsOf(course).length }],
      scores: [{ attemptId, percent: 0, subject: "mathematics" }], targets: [], next: [{ kind: "openMistakes", count: 2 }],
    });
    const { items } = await read(mistakesResponseSchema, who.browser, "GET /mistakes", undefined, { query });
    await who.browser.send("PUT /mistakes/[id]", { version: items[0]!.version, reason: null, note: null, isResolved: true }, { id: items[0]!.id, query });
    expect(await figures(who)).toMatchObject({ mistakesResolved: 1 });
    // Enough answers for a percent.
    for (let round = 0; round < 4; round += 1) await takeTest(who, testId);
    expect(await figures(who)).toMatchObject({
      accuracy: { state: "ready", percent: 0, of: 10 }, topics: [{ mastery: { state: "ready", percent: 0, of: 10 } }], next: [{ kind: "practiseTopic", subject: "mathematics" }, { kind: "openMistakes" }],
    });
    expect(await figures(who, "&subject=physics")).toMatchObject({ testsDone: 0, timedSeconds: 0, lessonsDone: 0, accuracy: { of: 0 }, topics: [], courses: [], scores: [] });
    await takeCourse(server, lineIds[0]!);
    expect(await figures(who)).toMatchObject({ testsDone: 5, courses: [] });
    expect(await figures(await learner())).toMatchObject({ testsDone: 0, topics: [], scores: [], next: [] });
    expect(await refusal(tutor.browser.send("GET /performance", undefined, { query }))).toBe("ACTION_FORBIDDEN");
  });

  it("count each part of a video once, on the day when it was watched", async () => {
    const who = await learner();
    const { course } = await makeCourse();
    await giveCourse(server, who.id, course.id);
    const { id: lessonId } = lessonsOf(course)[0]!;
    const { playbackId: id } = await read(playbackSchema, who.browser, "POST /my-courses/[courseId]/lessons/[lessonId]/playback", { replaces: null }, { parts: { courseId: course.id, lessonId } });
    // The player cannot report more than the time that passed.
    await server.sql("update app.playbacks set started_at = started_at - interval '1 hour' where id = $1", [id]);
    for (const [i, watched] of [[0, 60], [30, 90], [0, 60]].entries()) {
      const response = await who.browser.send("PUT /playbacks/[id]/progress", { sequence: i + 1, positionSeconds: 60, watched: [watched] }, { id });
      expect(response.ok, await response.clone().text()).toBe(true);
    }
    expect(await figures(who)).toMatchObject({ watchedSeconds: 90 });
  });
});

describe("weeks and months", () => {
  it("are kept from three days after their end, and never change then", async () => {
    const who = await learner();
    const { course, testId } = await makeCourse();
    await giveCourse(server, who.id, course.id);
    await server.sql("update identity.users set created_at = created_at - interval '70 days' where id = $1", [who.id]);
    const old = await takeTest(who, testId);
    await server.sql("alter table app.attempts disable trigger user");
    await server.sql("update app.attempts set submitted_at = submitted_at - interval '14 days' where id = $1", [old]);
    await server.sql("alter table app.attempts enable trigger user");
    const list = (kind: string, more = "") => read(periodsResponseSchema, who.browser, "GET /performance/periods", undefined, { query: `?kind=${kind}&limit=3${more}` });
    const weeks = await list("week");
    const thisWeek = spanOf("week", await today());
    expect(weeks.items.map(({ key }) => key)).toEqual([thisWeek, spanBefore(thisWeek), spanBefore(spanBefore(thisWeek))].map(({ key }) => key));
    expect(weeks.items[0]).toMatchObject({ isFinal: false, testsDone: 0 });
    expect(weeks.items[2]).toMatchObject({ isFinal: true, testsDone: 1 });
    const older = await list("week", `&cursor=${weeks.nextCursor}`);
    expect(older.items).toHaveLength(3);
    expect(older.items[0]!.key).toBe(spanBefore(spanNamedKey(weeks.items[2]!.from)).key);
    const { key } = weeks.items[2]!;
    await server.sql("alter table app.attempts disable trigger user");
    await server.sql("update app.attempts set submitted_at = submitted_at - interval '30 days' where id = $1", [old]);
    await server.sql("alter table app.attempts enable trigger user");
    const detail = await Promise.all(
      [1, 2].map(() => read(periodDetailSchema, who.browser, "GET /performance/periods/[key]", undefined, { query, parts: { key } })),
    );
    expect(detail[0]).toEqual(detail[1]);
    expect(detail[0]).toMatchObject({ period: weeks.items[2], before: { isFinal: true, testsDone: 0 }, topics: [{ subject: "mathematics" }] });
    expect(await list("month")).toMatchObject({ items: [{ isFinal: false }, { isFinal: expect.any(Boolean) }, {}] });
    for (const wrong of ["2027-W54", "2020-W01", "2040-01", "x"]) {
      expect(await refusal(who.browser.send("GET /performance/periods/[key]", undefined, { query, parts: { key: wrong } }))).toBe("NOT_FOUND");
    }
  });
  const spanNamedKey = (from: string) => spanOf("week", from);
});

describe("what a tutor sees", () => {
  it("is this course, for the students who have it now", async () => {
    const [who, idle, gone] = [await learner(), await learner(), await learner()];
    const [{ course, testId }, other] = [await makeCourse(), await makeCourse()];
    for (const { id } of [who, idle]) await giveCourse(server, id, course.id);
    const { lineIds } = await giveCourse(server, gone.id, course.id);
    await giveCourse(server, who.id, other.course.id);
    await takeTest(gone, testId);
    await takeCourse(server, lineIds[0]!);
    for (let round = 0; round < 5; round += 1) await takeTest(who, testId);
    await takeTest(who, other.testId);
    await finish(who, course, lessonsOf(course)[0]!.id);
    await finish(who, other.course, lessonsOf(other.course)[0]!.id);

    const students = (person: Staff, more = "") => person.browser.send("GET /managed-courses/[id]/students", undefined, { query: `${query}${more}`, parts: { id: course.id } });
    const listed = async (more = "") => courseStudentsResponseSchema.parse(await (await students(tutor, more)).json());
    const first = await listed("&sort=progress&limit=1");
    expect(first.items).toMatchObject([{ studentId: who.id, lessonsDone: 1, lessons: lessonsOf(course).length, accuracy: { state: "ready", percent: 0, of: 10 }, tasks: 0, lastActiveOn: await today() }]);
    expect((await listed(`&sort=progress&limit=1&cursor=${first.nextCursor}`)).items).toMatchObject([{ studentId: idle.id, lessonsDone: 0, lastActiveOn: null, accuracy: { of: 0 } }]);
    expect((await listed("&sort=lastActive")).items.map(({ studentId }) => studentId)).toEqual([who.id, idle.id]);
    expect((await listed(`&q=${encodeURIComponent(first.items[0]!.name)}`)).items.length).toBeGreaterThan(0);
    expect((await listed("&q=nobody")).items).toEqual([]);

    const performance = (person: Staff) => person.browser.send("GET /managed-courses/[id]/performance", undefined, { query, parts: { id: course.id } });
    const found = coursePerformanceSchema.parse(await (await performance(tutor)).json());
    expect(found).toMatchObject({ students: 2, activeLast7Days: 1, accuracy: { state: "ready", of: 10 }, topics: [{ mastery: { of: 10 } }], tests: [{ testId, attempts: 5, average: { of: 10 } }] });
    expect(found.lessons[0]).toMatchObject({ lessonId: lessonsOf(course)[0]!.id, finished: 1, started: 1 });
    for (const request of [students, performance]) {
      expect(await refusal(request(otherTutor))).toBe("NOT_FOUND");
      expect(await refusal(request(admin))).toBe("FORBIDDEN");
    }
  });
});

describe("certificates", () => {
  it("are for someone who did every lesson, once, and can be checked and revoked", async () => {
    const who = await learner();
    const { course } = await makeCourse();
    await giveCourse(server, who.id, course.id);
    const issue = (browser = who.browser) => browser.send("POST /certificates", { courseId: course.id });
    const list = () => read(certificatesResponseSchema, who.browser, "GET /certificates");
    expect(await refusal(issue())).toBe("ACTION_FORBIDDEN");
    expect(await refusal(issue((await learner()).browser))).toBe("NOT_FOUND");
    for (const { id } of lessonsOf(course)) await finish(who, course, id);
    expect(await list()).toEqual({ items: [], nextCursor: null, available: [{ courseId: course.id, title: course.content.title }] });
    const [one, two] = await Promise.all([issue(), issue()]);
    const certificate = certificateSchema.parse(await one.json());
    expect(certificateSchema.parse(await two.json())).toEqual(certificate);
    expect(certificate).toMatchObject({ state: "valid", courseTitle: course.content.title, completedOn: await today(), issuedOn: await today() });
    expect(await list()).toMatchObject({ items: [certificate], available: [] });
    expect((await server.sql("select detail from app.notifications where person_id = $1 and kind = 'certificateReady'", [who.id])).length).toBe(1);
    const check = (code: string) => new Browser().send("GET /certificate-checks/[code]", undefined, { parts: { code } });
    const { holderName, courseTitle, completedOn, issuedOn } = certificate;
    expect(certificateCheckSchema.parse(await (await check(certificate.code.toLowerCase())).json())).toEqual({ state: "valid", holderName, courseTitle, completedOn, issuedOn });
    for (const wrong of ["AAAA-AAAA-AAAA", "x"]) expect(await refusal(check(wrong))).toBe("NOT_FOUND");
    // Another name does not change it.
    await server.sql("update app.profiles set first_name = 'Changed' where person_id = $1", [who.id]);
    expect((await list()).items).toEqual([certificate]);

    const revoke = (person: Staff, version = 1) => person.browser.send("POST /managed-certificates/[id]/revoke", { version, reason: "Given by mistake" }, { id: certificate.id });
    expect(await refusal(revoke(tutor))).toBe("FORBIDDEN");
    expect(await refusal(revoke(admin, 2))).toBe("CONFLICT");
    const found = await read(managedCertificatesResponseSchema, admin.browser, "GET /managed-certificates", undefined, { query: `?q=${certificate.code}` });
    expect(found.items).toMatchObject([{ id: certificate.id, learnerId: who.id, canRevoke: true, version: 1 }]);
    expect(managedCertificateSchema.parse(await (await revoke(admin)).json())).toMatchObject({ state: "revoked", revokedReason: "Given by mistake", canRevoke: false, version: 2 });
    expect(await refusal(revoke(admin))).toBe("CONFLICT");
    expect(certificateCheckSchema.parse(await (await check(certificate.code)).json())).toEqual({ state: "revoked", revokedOn: await today() });
    expect(await server.sql("select actor_id, reason from app.audit_events where record_id = $1 and action = 'account.certificateRevoked'", [certificate.id])).toEqual([{ actor_id: admin.id, reason: "Given by mistake" }]);
    // A new one can be issued.
    const again = certificateSchema.parse(await (await issue()).json());
    expect(again).toMatchObject({ state: "valid", holderName: expect.stringContaining("Changed") });
    expect(again.code).not.toBe(certificate.code);
    expect((await list()).items).toHaveLength(2);
  });

  it("have milestones beside them, with how far each is", async () => {
    const who = await learner();
    const { course, testId } = await makeCourse();
    await giveCourse(server, who.id, course.id);
    await finish(who, course, lessonsOf(course)[0]!.id);
    await takeTest(who, testId);
    const { items } = await read(achievementsResponseSchema, who.browser, "GET /achievements");
    expect(items.map(({ kind, done, needed, reachedAt }) => [kind, done, needed, reachedAt !== null])).toEqual([
      ["firstLesson", 1, 1, true], ["firstTest", 1, 1, true], ["firstTask", 0, 1, false], ["tenMistakesResolved", 0, 10, false], ["sevenActiveDays", 1, 7, false], ["firstCourseDone", 0, 1, false],
    ]);
  });
});
