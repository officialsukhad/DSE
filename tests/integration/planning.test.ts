import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { z } from "zod";
import { revisionTaskSchema, revisionTasksResponseSchema } from "../../src/contracts/assessment";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import {
  examDatesResponseSchema, examReleaseSchema, examReleasesResponseSchema, planEntriesResponseSchema, planEntrySchema, planProposalSchema, studyPlanSchema,
  type createEntryRequestSchema, type ExamRelease, type PlanEntry, type PlanSettings, type releaseActions,
} from "../../src/contracts/planner";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { readSimulatedMessages } from "../support/simulated-messages";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { addQuestion, addTest, giveCourse, lessonsOf, publishWith, startCourse, takeCourse } from "./learning-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let admin: Staff;
let content: Staff;
let count = 0;
const query = "?locale=en";

beforeAll(async () => {
  server = await startServer();
  [tutor, admin, content] = [
    await staffMember(server, "plan-tutor@example.invalid", "tutor"),
    await staffMember(server, "plan-admin@example.invalid", "admin"),
    await staffMember(server, "plan-content@example.invalid", "content"),
  ];
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("delete from identity.attempts");
});

const today = async (days = 0) => (await server.sql<{ day: string }>("select to_char(app.today_in_hong_kong() + $1::integer, 'YYYY-MM-DD') as day", [days]))[0]!.day;
interface Learner { browser: Browser; id: string; email: string }
async function learner(): Promise<Learner> {
  const email = `plan-student-${++count}@example.invalid`;
  return { browser: await registerFully(server, email), id: await idOf(server, email), email };
}
const settings: PlanSettings = {
  examYear: 2040, form: "s6", subjects: [{ subject: "mathematics", target: "5", weakTopics: [] }], weekdayMinutes: [60, 60, 60, 60, 60, 60, 60],
  sessionMinutes: 45, breakMinutes: 10, weeklyGoalMinutes: null,
};
const reminders = { dailyAt: null as string | null, weekly: false };
const savePlan = ({ browser }: Learner, version = 0, changes: Partial<PlanSettings> = {}, remind = reminders) =>
  read(studyPlanSchema, browser, "PUT /study-plan", { version, settings: { ...settings, ...changes }, reminders: remind });
const planOf = ({ browser }: Learner) => read(studyPlanSchema, browser, "GET /study-plan");
const daysOf = async ({ browser }: Learner, days = 28) =>
  read(planEntriesResponseSchema, browser, "GET /study-plan/entries", undefined, { query: `${query}&from=${await today()}&to=${await today(days - 1)}` });
const entriesOf = async (who: Learner) => (await daysOf(who)).entries;
const ownEntry = async (changes: object = {}): Promise<z.infer<typeof createEntryRequestSchema>> => ({
  id: randomUUID(), kind: "study", title: "Read chapter 2", subject: "mathematics", day: await today(), startsAt: "10:00", minutes: 30, link: { kind: "none" }, ...changes,
});
const addEntry = async ({ browser }: Learner, changes: object = {}) => read(planEntrySchema, browser, "POST /study-plan/entries", await ownEntry(changes));
const changed = ({ version, kind, title, subject, day, startsAt, minutes, isDone }: PlanEntry, changes: object) => ({ version, kind, title, subject, day, startsAt, minutes, isDone, ...changes });
const saveEntry = ({ browser }: Learner, entry: PlanEntry, changes: object) => read(planEntrySchema, browser, "PUT /study-plan/entries/[id]", changed(entry, changes), { id: entry.id });
const propose = async (who: Learner, kind: "plan" | "catchUp" = "plan", options: object = {}) =>
  read(planProposalSchema, who.browser, "POST /study-plan/proposals", { kind, version: (await planOf(who)).version }, options);
const accept = async (who: Learner, id: string, version?: number) =>
  who.browser.send("POST /study-plan/proposals/[id]/accept", { version: version ?? (await planOf(who)).version }, { id });

async function makeCourse(): Promise<{ course: ManagedCourse; testId: string }> {
  const started = await startCourse(tutor, `plan-${++count}`);
  const { id: testId } = await addTest(tutor, started.id, [await addQuestion(tutor)]);
  return { course: await publishWith(tutor, admin, started, [{ kind: "test", id: testId, number: 1 }]), testId };
}

describe("the settings of a study plan", () => {
  it("start empty, and are saved once for each version", async () => {
    const who = await learner();
    expect(await planOf(who)).toEqual({ version: 0, settings: null, today: await today(), isOutdated: false, reminders });
    expect(await savePlan(who)).toMatchObject({ version: 1, settings });
    // The same save again, because its reply was lost.
    expect(await savePlan(who)).toMatchObject({ version: 1 });
    expect(await refusal(who.browser.send("PUT /study-plan", { version: 0, settings: { ...settings, sessionMinutes: 30 }, reminders }))).toBe("CONFLICT");
    const two = await Promise.all([20, 25].map((sessionMinutes) => who.browser.send("PUT /study-plan", { version: 1, settings: { ...settings, sessionMinutes }, reminders })));
    expect(two.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("refuse a subject that does not exist, and someone who is no student", async () => {
    const who = await learner();
    const wrong = { version: 0, settings: { ...settings, subjects: [{ subject: "magic", target: null, weakTopics: [] }] }, reminders };
    expect(await refusal(who.browser.send("PUT /study-plan", wrong))).toBe("VALIDATION_FAILED, settings.subjects.0.subject INVALID_FORMAT");
    expect(await refusal(tutor.browser.send("GET /study-plan"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(new Browser().send("GET /study-plan"))).toBe("UNAUTHENTICATED");
  });
});

describe("entries", () => {
  it("are only one's own, are made once, and refuse an old version", async () => {
    const [who, other] = [await learner(), await learner()];
    const body = await ownEntry();
    const made = await Promise.all([1, 2].map(() => read(planEntrySchema, who.browser, "POST /study-plan/entries", body)));
    expect(made[0]).toEqual(made[1]);
    const entry = made[0]!;
    expect(entry).toMatchObject({ source: "own", isKept: true, reason: null, isMissed: false, link: { kind: "none" } });
    expect(await daysOf(who, 2)).toEqual({
      entries: [entry], fixed: [], missedBefore: 0,
      days: [{ day: await today(), plannedMinutes: 30, availableMinutes: 0 }, { day: await today(1), plannedMinutes: 0, availableMinutes: 0 }],
    });
    expect(await entriesOf(other)).toEqual([]);
    expect(await refusal(other.browser.send("PUT /study-plan/entries/[id]", changed(entry, {}), { id: entry.id }))).toBe("NOT_FOUND");
    const moved = await saveEntry(who, entry, { day: await today(3), isDone: true });
    expect(moved).toMatchObject({ version: 2, day: await today(3), isDone: true });
    expect(await refusal(who.browser.send("PUT /study-plan/entries/[id]", changed(entry, { title: "Other" }), { id: entry.id }))).toBe("CONFLICT");
    const remove = (browser: Browser, version: number) => browser.send("DELETE /study-plan/entries/[id]", undefined, { id: entry.id, query: `?version=${version}` });
    expect(await refusal(remove(who.browser, 1))).toBe("CONFLICT");
    expect((await remove(other.browser, 2)).status).toBe(204);
    expect(await entriesOf(who)).toHaveLength(1);
    expect((await remove(who.browser, 2)).status).toBe(204);
    expect((await remove(who.browser, 2)).status).toBe(204);
    expect(await entriesOf(who)).toEqual([]);
  });

  it("open only what the student may open, and nothing after access ended", async () => {
    const who = await learner();
    const { course, testId } = await makeCourse();
    const lesson = { kind: "lesson", courseId: course.id, lessonId: lessonsOf(course)[0]!.id };
    for (const link of [lesson, { kind: "test", testId }]) expect(await refusal(who.browser.send("POST /study-plan/entries", await ownEntry({ link })))).toBe("NOT_FOUND");
    const { lineIds } = await giveCourse(server, who.id, course.id);
    for (const link of [lesson, { kind: "test", testId }]) expect(await addEntry(who, { link })).toMatchObject({ link });
    await takeCourse(server, lineIds[0]!);
    expect((await entriesOf(who)).map(({ link }) => link)).toEqual([{ kind: "none" }, { kind: "none" }]);
  });

  it("finish a revision task and its entry together, and leave the task when the entry is removed", async () => {
    const who = await learner();
    const task = await read(revisionTaskSchema, who.browser, "POST /revision-tasks", { id: randomUUID(), title: "Practise", dueOn: null, about: { kind: "none" } });
    const link = { kind: "revisionTask", revisionTaskId: task.id };
    const entry = await addEntry(who, { link });
    expect(entry).toMatchObject({ id: task.id, link });
    const tasks = async () => (await read(revisionTasksResponseSchema, who.browser, "GET /revision-tasks", undefined, { query: "?show=all" })).items;
    const done = await saveEntry(who, entry, { isDone: true });
    expect(await tasks()).toMatchObject([{ id: task.id, isDone: true }]);
    await who.browser.send("DELETE /study-plan/entries/[id]", undefined, { id: entry.id, query: `?version=${done.version}` });
    expect(await tasks()).toMatchObject([{ id: task.id, dueOn: null }]);
    // An entry that was never a revision task is not in that list.
    const only = await addEntry(who);
    expect(await tasks()).toHaveLength(1);
    expect((await who.browser.send("DELETE /revision-tasks/[id]", undefined, { id: only.id })).status).toBe(204);
    expect(await entriesOf(who)).toHaveLength(1);
  });

  it("refuse more than 42 days, an end before the start, and a day that is full", async () => {
    const who = await learner();
    for (const days of ["from=2027-01-01&to=2027-02-12", "from=2027-01-02&to=2027-01-01"]) {
      expect(await refusal(who.browser.send("GET /study-plan/entries", undefined, { query: `${query}&${days}` }))).toBe("VALIDATION_FAILED, to INVALID_FORMAT");
    }
    for (let i = 0; i < 30; i += 1) await addEntry(who, { minutes: 5 });
    expect(await refusal(who.browser.send("POST /study-plan/entries", await ownEntry()))).toBe("ACTION_FORBIDDEN");
  });
});

describe("a proposal", () => {
  it("changes nothing until it is accepted, and then all of it, once", async () => {
    const who = await learner();
    const { course } = await makeCourse();
    await giveCourse(server, who.id, course.id);
    expect(await refusal(who.browser.send("POST /study-plan/proposals", { kind: "plan", version: 1 }))).toBe("CONFLICT");
    await savePlan(who);
    const own = await addEntry(who, { minutes: 90 });
    const proposal = await propose(who);
    expect(proposal).toMatchObject({ kind: "plan", kept: 1, moved: [], removed: [], overloadedDays: [{ day: await today(), plannedMinutes: 90, availableMinutes: 60 }] });
    expect(proposal.added.filter(({ reason }) => reason === "nextLesson").length).toBeGreaterThanOrEqual(lessonsOf(course).length);
    // Today is full with their own.
    expect(proposal.added.some(({ day }) => day === own.day)).toBe(false);
    expect(await entriesOf(who)).toEqual([own]);

    const other = await learner();
    await savePlan(other);
    expect(await refusal(accept(other, proposal.id))).toBe("NOT_FOUND");
    expect(await refusal(accept(who, proposal.id, 9))).toBe("CONFLICT");
    const both = await Promise.all([accept(who, proposal.id, 1), accept(who, proposal.id, 1)]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    expect(await entriesOf(who)).toHaveLength(1 + proposal.added.length);
    expect(await planOf(who)).toMatchObject({ version: 2, isOutdated: false });
    // Worked out again from the same, it is the same plan.
    expect(await propose(who)).toMatchObject({ added: [], moved: [], removed: [], kept: 1 });
  });

  it("is refused after an entry changed, and is over after an hour", async () => {
    const who = await learner();
    await savePlan(who);
    const [first, second] = [await propose(who), await propose(who)];
    await addEntry(who);
    expect(await refusal(accept(who, first.id))).toBe("CONFLICT");
    await server.sql("update app.plan_proposals set expires_at = clock_timestamp() where id = $1", [second.id]);
    expect(await refusal(accept(who, second.id))).toBe("NOT_FOUND");
    const key = randomUUID();
    const [one, same] = await Promise.all([propose(who, "plan", { key }), propose(who, "plan", { key })]);
    expect(same).toEqual(one);
  });

  it("keeps what the student moved or did, and does not bring back what they removed", async () => {
    const who = await learner();
    await giveCourse(server, who.id, (await makeCourse()).course.id);
    await savePlan(who);
    await accept(who, (await propose(who)).id);
    const [moved, finished, removed, ...rest] = await entriesOf(who);
    expect(await saveEntry(who, moved!, { title: "My own words" })).toMatchObject({ isKept: true, source: "plan" });
    expect(await saveEntry(who, finished!, { isDone: true })).toMatchObject({ isKept: false });
    await who.browser.send("DELETE /study-plan/entries/[id]", undefined, { id: removed!.id, query: `?version=${removed!.version}` });
    // Another length of a session makes other pieces.
    await savePlan(who, 2, { sessionMinutes: 20 });
    expect(await planOf(who)).toMatchObject({ isOutdated: true });
    const next = await propose(who);
    expect(next.removed.map(({ entryId }) => entryId).every((id) => rest.some((entry) => entry.id === id))).toBe(true);
    await accept(who, next.id);
    const after = await entriesOf(who);
    expect(after.find(({ id }) => id === moved!.id)).toMatchObject({ title: "My own words", day: moved!.day });
    expect(after.find(({ id }) => id === finished!.id)).toMatchObject({ isDone: true });
    expect(after.map(({ id }) => id)).not.toContain(removed!.id);
  });

  it("has nothing of a course whose access ended", async () => {
    const who = await learner();
    const { lineIds } = await giveCourse(server, who.id, (await makeCourse()).course.id);
    await savePlan(who);
    await takeCourse(server, lineIds[0]!);
    expect((await propose(who)).added.every(({ reason }) => reason === "balance")).toBe(true);
  });

  it("finds new days for what was missed, and says what has no room", async () => {
    const who = await learner();
    await savePlan(who);
    for (const minutes of [50, 50, 200]) await addEntry(who, { minutes, title: `${minutes} minutes` });
    await addEntry(who, { kind: "exam", title: "Mock paper at school" });
    await server.sql("update app.revision_tasks set due_on = due_on - 3 where person_id = $1", [who.id]);
    expect(await daysOf(who)).toMatchObject({ entries: [], missedBefore: 4 });
    const proposal = await propose(who, "catchUp");
    expect(proposal.moved.map(({ to }) => to)).toEqual([await today(), await today(1)]);
    expect(proposal).toMatchObject({ added: [], removed: [], notPlaced: [{ title: "200 minutes", minutes: 200, dueOn: null }] });
    await accept(who, proposal.id);
    expect(await daysOf(who)).toMatchObject({ entries: [{ minutes: 50, isMissed: false }, { minutes: 50 }], missedBefore: 2 });
  });
});

describe("study time", () => {
  it("counts no minute twice, and only what has just passed", async () => {
    const who = await learner();
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
    const session = (endedAt: string, minutes: number, changes: object = {}) => ({ id: randomUUID(), entryId: null, subject: null, endedAt, seconds: minutes * 60, ...changes });
    const send = (body: object) => who.browser.send("POST /study-sessions", body);
    const total = async () => (await server.sql<{ seconds: number }>("select coalesce(sum(seconds), 0)::integer as seconds from app.study_sessions where person_id = $1", [who.id]))[0]!.seconds;
    const first = session(at(30), 30);
    expect((await send(first)).status).toBe(204);
    expect((await send(first)).status).toBe(204);
    expect(await total()).toBe(1800);
    // Twenty of its thirty minutes are counted already.
    const [a, b] = [session(at(20), 30), session(at(20), 30)];
    await Promise.all([send(a), send(b)]);
    expect(await total()).toBe(2400);
    expect(await refusal(send(session(at(-10), 5)))).toBe("VALIDATION_FAILED, endedAt INVALID_FORMAT");
    expect(await refusal(send(session(at(25 * 60), 5)))).toBe("VALIDATION_FAILED, endedAt INVALID_FORMAT");
    const { id: entryId } = await addEntry(await learner());
    expect(await refusal(send(session(at(1), 1, { entryId })))).toBe("NOT_FOUND");
  });
});

describe("reminders", () => {
  it("come once a day, at the chosen time or later", async () => {
    const who = await learner();
    const { runJobs } = await import("../../src/server/jobs/run");
    const told = async () => (await read(notificationsResponseSchema, who.browser, "GET /notifications", undefined, { query })).items.map(({ notice }) => notice);
    await savePlan(who, 0, {}, { dailyAt: "00:00", weekly: false });
    await addEntry(who);
    await Promise.all([runJobs(), runJobs()]);
    await runJobs();
    expect(await told()).toEqual([{ kind: "planToday", day: await today() }]);
    // Nothing planned is nothing to say.
    const idle = await learner();
    await savePlan(idle, 0, {}, { dailyAt: "00:00", weekly: false });
    await runJobs();
    expect((await read(notificationsResponseSchema, idle.browser, "GET /notifications", undefined, { query })).items).toEqual([]);
  });

  it("come by email only to who asked for them, and not about a day that is over", async () => {
    const { runJobs } = await import("../../src/server/jobs/run");
    const people = [await learner(), await learner(), await learner()];
    for (const [place, who] of people.entries()) {
      await savePlan(who, 0, {}, { dailyAt: "00:00", weekly: false });
      await addEntry(who, { title: "Secret words" });
      // The second wants nothing on the site, and still gets the email.
      if (place > 0) expect((await who.browser.send("PUT /account/notification-preferences", { version: 0, groups: [{ group: "reminders", onSite: place === 2, byEmail: true }], quiet: null })).status).toBe(200);
    }
    const [none, sent, late] = people.map(({ email }) => () => readSimulatedMessages(server.messages, email).filter(({ kind }) => kind === "planToday"));
    await server.sql("select app.remind_of($1)", [people[2]!.id]);
    await server.sql("update app.notifications set detail = jsonb_build_object('day', app.today_in_hong_kong() - 1) where person_id = $1", [people[2]!.id]);
    await runJobs();
    await runJobs();
    await expect.poll(() => sent!().length).toBe(1);
    expect(sent!()[0]).toMatchObject({ day: await today() });
    expect(JSON.stringify(sent!())).not.toContain("Secret");
    expect([none!(), late!()]).toEqual([[], []]);
    expect((await read(notificationsResponseSchema, people[1]!.browser, "GET /notifications", undefined, { query })).items).toEqual([]);
  });
});

describe("examination dates", () => {
  const act = ({ browser }: Staff, { id, version }: ExamRelease, action: (typeof releaseActions)[number], note: string | null = null) =>
    browser.send("POST /managed-exam-dates/[id]/actions", { action, version, note }, { id });
  const acted = async (response: Promise<Response>) => examReleaseSchema.parse(await (await response).json());

  it("reach students only after another person published them, and then change the plan", async () => {
    const who = await learner();
    const source = { name: "Example Office", url: "https://example.com/timetable", checkedOn: await today() };
    const items = [{ id: randomUUID(), subject: "mathematics", title: { en: "Paper 1", "zh-HK": "試卷一" }, day: await today(2), startsAt: "08:30" }];
    expect(await refusal(tutor.browser.send("POST /managed-exam-dates", { year: 2039 }))).toBe("FORBIDDEN");
    const made = await read(examReleaseSchema, content.browser, "POST /managed-exam-dates", { year: 2039 });
    expect(made).toMatchObject({ number: 1, state: "draft", canEdit: true, actions: ["submit"] });
    expect(await refusal(content.browser.send("POST /managed-exam-dates", { year: 2039 }))).toBe("CONFLICT");
    expect(await refusal(act(content, made, "submit"))).toBe("VALIDATION_FAILED, source REQUIRED, items REQUIRED");
    const save = (version: number, changes: object = {}) => content.browser.send("PUT /managed-exam-dates/[id]", { version, source, items, ...changes }, { id: made.id });
    expect(await refusal(save(1, { source: { ...source, checkedOn: await today(1) } }))).toBe("VALIDATION_FAILED, source.checkedOn INVALID_FORMAT");
    expect(await refusal(save(1, { source: { ...source, url: "http://example.com" } }))).toBe("VALIDATION_FAILED, source.url INVALID_FORMAT");
    const saved = await acted(save(1));
    expect(await acted(save(1))).toEqual(saved);
    expect(await refusal(save(1, { items: [] }))).toBe("CONFLICT");
    const sent = await acted(act(content, saved, "submit"));
    expect(await refusal(act(content, sent, "publish"))).toBe("ACTION_FORBIDDEN");
    const shown = (browser: Browser) => read(examDatesResponseSchema, browser, "GET /exam-dates", undefined, { query: `${query}&year=2039` });
    expect(await shown(who.browser)).toEqual({ year: 2039, source: null, items: [] });

    await giveCourse(server, who.id, (await makeCourse()).course.id);
    await savePlan(who, 0, { examYear: 2039 });
    await accept(who, (await propose(who)).id);
    const waiting = examReleaseSchema.parse(await read(examReleaseSchema, admin.browser, "GET /managed-exam-dates/[id]", undefined, { id: made.id }));
    expect(waiting).toMatchObject({ canEdit: false, actions: ["return", "publish"] });
    const live = await acted(act(admin, waiting, "publish"));
    expect(await shown(who.browser)).toEqual({ year: 2039, source, items: [{ ...items[0], title: "Paper 1" }] });
    expect(await planOf(who)).toMatchObject({ isOutdated: true });
    expect((await daysOf(who)).fixed).toEqual([{ kind: "exam", title: "Paper 1", subject: "mathematics", day: await today(2), startsAt: "08:30", taskId: null }]);
    // Nothing is planned after its last examination.
    await accept(who, (await propose(who)).id);
    expect((await entriesOf(who)).every(({ day }) => day <= items[0]!.day)).toBe(true);

    const next = await read(examReleaseSchema, content.browser, "POST /managed-exam-dates", { year: 2039 });
    expect(next).toMatchObject({ number: 2, items, source });
    expect((await read(examReleasesResponseSchema, admin.browser, "GET /managed-exam-dates", undefined, { query: "?year=2039" })).items.map(({ number }) => number)).toEqual([2, 1]);
    await acted(act(admin, live, "withdraw"));
    expect(await shown(who.browser)).toMatchObject({ source: null });
  });
});
