import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { studentHomeSchema, studentLessonSchema } from "../../src/contracts/learning";
import {
  managedTaskSchema, managedTasksResponseSchema, savedWorkSchema, studentTaskSchema, tasksResponseSchema, writtenWorkSchema, writtenWorksResponseSchema,
  type ManagedTask, type StudentTask, type TaskContent,
} from "../../src/contracts/marking";
import { materialReviewSchema } from "../../src/contracts/material-review";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { exampleTask } from "../support/learning-examples";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { png, sendFile } from "./file-records";
import { giveCourse, lessonsOf, names, publishWith, startCourse, takeCourse, withMaterials, words } from "./learning-records";
import { act, managed, read, refreshProof, refusal, save, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let otherTutor: Staff;
let admin: Staff;
let student: Browser;
let other: Browser;
let person: string;
let count = 0;
const query = "?locale=en";

beforeAll(async () => {
  server = await startServer();
  tutor = await staffMember(server, "work-tutor@example.invalid", "tutor");
  otherTutor = await staffMember(server, "work-other-tutor@example.invalid", "tutor");
  admin = await staffMember(server, "work-admin@example.invalid", "admin");
  student = await registerFully(server, "work-student@example.invalid");
  other = await registerFully(server, "work-other@example.invalid");
  person = await idOf(server, "work-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const taskLike = (changes: Partial<TaskContent> = {}): TaskContent => ({ ...exampleTask.content, minutes: null, ...changes });
const actOn = ({ id, version }: ManagedTask, action: string, browser = tutor.browser) => browser.send("POST /managed-tasks/[id]/actions", { action, version }, { id });
const draftTask = (courseId: string, content: TaskContent) => read(managedTaskSchema, tutor.browser, "POST /managed-tasks", { courseId, content });
const finishTask = async (task: ManagedTask) => managedTaskSchema.parse(await (await actOn(task, "finish")).json());
const addTask = async (courseId: string, changes: Partial<TaskContent> = {}) => finishTask(await draftTask(courseId, taskLike(changes)));

interface Made { course: ManagedCourse; task: ManagedTask; line: string }
async function make(changes: Partial<TaskContent> = {}): Promise<Made> {
  const started = await startCourse(tutor, `works-${++count}`);
  const task = await addTask(started.id, changes);
  const course = await publishWith(tutor, admin, started, [{ kind: "task", id: task.id, number: 1 }]);
  return { course, task, line: (await giveCourse(server, person, course.id)).lineIds[0]! };
}
const get = (id: string, browser = student) => browser.send("GET /tasks/[id]", undefined, { id, query });
const show = (id: string) => read(studentTaskSchema, student, "GET /tasks/[id]", undefined, { id, query });
const written = (...texts: string[]) => texts.map((text) => ({ id: randomUUID(), text }));
const put = (id: string, revision: number, texts: string[], more: object = {}, browser = student) =>
  browser.send("PUT /tasks/[id]/draft", { revision, plan: "", paragraphs: written(...texts), fileIds: [], ...more }, { id, query });
/** Saves, and checks that the reply and the task agree on whether it can be submitted. */
async function keep(id: string, revision: number, texts: string[], more: object = {}) {
  const saved = savedWorkSchema.parse(await (await put(id, revision, texts, more)).json());
  expect(saved.canSubmit).toBe((await show(id)).canSubmit);
  return saved;
}
const submit = (id: string, revision: number, browser = student, key?: string) => browser.send("POST /tasks/[id]/submit", { revision }, { id, query, key });
const hand = async (id: string, revision: number) => studentTaskSchema.parse(await (await submit(id, revision)).json());
const selfCheck = (id: string, number: number | string, marks: { criterionId: string; marks: number }[], browser = student) =>
  browser.send("PUT /tasks/[id]/versions/[number]/self-check", { marks, note: "I think so" }, { query, parts: { id, number: String(number) } });
/** Moves the start of the access, and with it the date of the task. The database refuses that otherwise. */
async function startedDaysAgo(line: string, days: number) {
  await server.sql("alter table app.course_access disable trigger fixed");
  await server.sql("update app.course_access set starts_at = now() - make_interval(days => $2) where line_id = $1", [line, days]);
  await server.sql("alter table app.course_access enable trigger fixed");
}

describe("a tutor's task", () => {
  it("has a draft and finished versions", async () => {
    const course = await startCourse(tutor, `works-${++count}`);
    const incomplete = await draftTask(course.id, taskLike({ prompt: { en: null, "zh-HK": words("題目").en }, guide: { en: words("a").en, "zh-HK": [] } }));
    expect(await refusal(actOn(incomplete, "finish"))).toBe("VALIDATION_FAILED, guide.zh-HK REQUIRED, prompt.en REQUIRED");
    const staff = await draftTask(course.id, taskLike({ markedBy: "staff" }));
    expect(await refusal(actOn(staff, "finish"))).toBe("VALIDATION_FAILED, markedBy INVALID_FORMAT");
    const task = await addTask(course.id);
    expect(task).toMatchObject({ latest: 1, version: 2, hasChanges: false });
    expect(await refusal(actOn(task, "finish"))).toBe("CONFLICT");
    const saved = await read(managedTaskSchema, tutor.browser, "PUT /managed-tasks/[id]", { version: 2, content: taskLike({ kind: "assignment" }) }, { id: task.id });
    expect(saved).toMatchObject({ version: 3, hasChanges: true });
    const list = await read(managedTasksResponseSchema, tutor.browser, "GET /managed-tasks", undefined, { query: `?courseId=${course.id}` });
    expect(list.items.map(({ kind }) => kind)).toEqual(["assignment", "essay", "essay"]);
    for (const answer of [actOn(saved, "finish", otherTutor.browser), otherTutor.browser.send("GET /managed-tasks/[id]", undefined, { id: task.id }), otherTutor.browser.send("GET /managed-tasks", undefined, { query: `?courseId=${course.id}` })]) {
      expect(await refusal(answer)).toBe("NOT_FOUND");
    }
    expect(await refusal(student.send("GET /managed-tasks/[id]", undefined, { id: task.id }))).toBe("FORBIDDEN");
  });

  it("is shown whole to whoever approves the course, with its files", async () => {
    const file = await sendFile(tutor.browser, { purpose: "taskFile" });
    const hidden = await sendFile(tutor.browser, { purpose: "questionPicture", type: "image/png", bytes: png() });
    const course = await startCourse(tutor, `works-${++count}`);
    const picture = [{ kind: "picture" as const, fileId: hidden.id, alt: "Scheme" }];
    const task = await addTask(course.id, { fileIds: [file.id], guide: { en: picture, "zh-HK": picture } });
    expect(await refusal(admin.browser.send("GET /files/[id]", undefined, { id: file.id }))).toBe("NOT_FOUND");
    await act(tutor, await save(tutor, course, withMaterials(course.content, [{ kind: "task", id: task.id, number: 1 }])), "submit");
    const review = await admin.browser.send("GET /managed-courses/[id]/materials/[materialId]", undefined, { id: course.id, parts: { materialId: task.id } });
    expect(materialReviewSchema.parse(await review.json())).toMatchObject({ kind: "task", number: 1, task: { content: task.content } });
    for (const { id } of [file, hidden]) expect((await admin.browser.send("GET /files/[id]/content", undefined, { id })).status).toBe(200);
    await expect(server.sql("update app.item_versions set content = '{}'")).rejects.toMatchObject({ code: "23514" });
  });
});

describe("a student's work", () => {
  it("shows the marking scheme and example answer only after submitting", async () => {
    const secret = "SECRET-WORDS";
    const file = await sendFile(tutor.browser, { purpose: "taskFile" });
    const hidden = await sendFile(tutor.browser, { purpose: "questionPicture", type: "image/png", bytes: png() });
    const picture = { kind: "picture" as const, fileId: hidden.id, alt: secret };
    const { task, course } = await make({ fileIds: [file.id], guide: words(secret), exampleAnswer: { en: [picture], "zh-HK": [picture] } });
    const replies: string[] = [];
    replies.push(await (await get(task.id)).text(), await (await put(task.id, 0, ["My first words"])).text());
    for (const answer of [get(task.id), student.send("GET /tasks", undefined, { query }), student.send("GET /student-home", undefined, { query }),
      student.send("GET /my-courses/[courseId]/lessons/[lessonId]", undefined, { parts: { courseId: course.id, lessonId: lessonsOf(course)[0]!.id }, query })]) replies.push(await (await answer).text());
    for (const reply of replies) for (const word of [secret, hidden.id]) expect(reply).not.toContain(word);
    const before = studentTaskSchema.parse(JSON.parse(replies[2]!));
    expect(before).toMatchObject({ state: "draft", guide: null, exampleAnswer: null, canSubmit: true, versions: [], files: [{ id: file.id }], criteria: [{ maximum: 10 }] });
    const content = (id: string, browser = student) => browser.send("GET /files/[id]/content", undefined, { id });
    expect((await content(file.id)).status).toBe(200);
    expect(await refusal(content(hidden.id))).toBe("NOT_FOUND");
    expect(await hand(task.id, before.draft.revision)).toMatchObject({ state: "submitted", canSubmit: false, guide: [{ text: secret }], exampleAnswer: [{ alt: secret }], versions: [{ number: 1, isLate: false, selfCheck: null }] });
    expect((await content(hidden.id)).status).toBe(200);
    for (const { id } of [file, hidden]) expect(await refusal(content(id, other))).toBe("NOT_FOUND");
  });

  it("keeps two tabs apart, and takes the same save twice", async () => {
    const { task } = await make();
    const [one, two] = [written("One"), written("Two")];
    const send = (paragraphs: object[], revision = 0) => student.send("PUT /tasks/[id]/draft", { revision, plan: "Plan", paragraphs, fileIds: [] }, { id: task.id, query });
    const both = await Promise.all([send(one), send(two)]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = both[0]!.ok ? one : two;
    expect(savedWorkSchema.parse(await (await send(winner)).json())).toEqual(savedWorkSchema.parse(await both.find(({ ok }) => ok)!.json()));
    expect((await show(task.id)).draft).toMatchObject({ revision: 1, plan: "Plan", paragraphs: winner });
    expect(await refusal(submit(task.id, 2))).toBe("CONFLICT");
  });

  it("is submitted as numbered versions that never change", async () => {
    const { task } = await make();
    expect(await refusal(submit(task.id, 1))).toBe("CONFLICT");
    expect((await keep(task.id, 0, [])).canSubmit).toBe(false);
    expect(await refusal(submit(task.id, 1))).toBe("VALIDATION_FAILED, paragraphs REQUIRED");
    expect((await keep(task.id, 1, ["First"])).canSubmit).toBe(true);
    const all = await Promise.all(Array.from({ length: 5 }, () => hand(task.id, 2)));
    for (const one of all) expect(one.versions).toHaveLength(1);
    // The plan does not count, and nor do the identifiers of the paragraphs.
    expect((await keep(task.id, 2, ["First"], { plan: "Another plan" })).canSubmit).toBe(false);
    expect((await hand(task.id, 3)).versions).toHaveLength(1);
    await keep(task.id, 3, ["First", "Second"]);
    expect(await show(task.id)).toMatchObject({ canSubmit: true, state: "submitted" });
    const done = await hand(task.id, 4);
    expect(done.versions.map(({ number, paragraphs }) => [number, paragraphs.map(({ text }) => text)])).toEqual([[2, ["First", "Second"]], [1, ["First"]]]);
    await expect(server.sql("update app.work_versions set paragraphs = '[]'")).rejects.toMatchObject({ code: "23514" });
    await server.sql("insert into app.work_versions (work_id, number, task_number, is_late, paragraphs, file_ids) select id, version, 1, false, '[]', '{}' from app.works, generate_series(3, 20) version where task_id = $1", [task.id]);
    expect((await keep(task.id, 4, ["Third"])).canSubmit).toBe(false);
    expect(await refusal(submit(task.id, 5))).toBe("ACTION_FORBIDDEN");
  });

  it("belongs to one student with access to the course", async () => {
    const { task, line } = await make();
    await keep(task.id, 0, ["Mine"]);
    for (const answer of [get(task.id, other), put(task.id, 0, ["Theirs"], {}, other), submit(task.id, 1, other), selfCheck(task.id, 1, [], other)]) expect(await refusal(answer)).toBe("NOT_FOUND");
    expect(await refusal(get(task.id, tutor.browser))).toBe("ACTION_FORBIDDEN");
    await takeCourse(server, line);
    for (const answer of [get(task.id), put(task.id, 1, ["Later"]), submit(task.id, 1)]) expect(await refusal(answer)).toBe("NOT_FOUND");
  });

  it("follows the date, counted from the start of the student's access", async () => {
    const late = (rule: TaskContent["late"]) => make({ dueAfterDays: 7, late: rule });
    const [marked, accepted, refused] = [await late("acceptAndMarkLate"), await late("accept"), await late("refuse")];
    const before = await show(marked.task.id);
    expect(Date.parse(before.dueAt!)).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    for (const { task } of [marked, accepted, refused]) await keep(task.id, 0, ["Words"]);
    expect((await show(refused.task.id)).canSubmit).toBe(true);
    for (const { line } of [marked, accepted, refused]) await startedDaysAgo(line, 8);
    expect((await hand(marked.task.id, 1)).versions[0]!.isLate).toBe(true);
    expect((await hand(accepted.task.id, 1)).versions[0]!.isLate).toBe(false);
    expect(await show(refused.task.id)).toMatchObject({ canSubmit: false, state: "draft" });
    expect(await refusal(submit(refused.task.id, 1))).toBe("ACTION_FORBIDDEN");
    // The draft can still be saved.
    expect((await keep(refused.task.id, 1, ["More words"])).canSubmit).toBe(false);
  });

  it("keeps the student's own files, and takes no others", async () => {
    const plain = await make({ canAttach: false });
    const { task } = await make();
    const mine = await sendFile(student, { purpose: "studentWork", type: "image/png", bytes: png() });
    const theirs = await sendFile(other, { purpose: "studentWork", type: "image/png", bytes: png() });
    expect(await refusal(put(plain.task.id, 0, ["a"], { fileIds: [mine.id] }))).toBe("VALIDATION_FAILED, fileIds INVALID_FORMAT");
    expect(await refusal(put(task.id, 0, ["a"], { fileIds: [theirs.id] }))).toBe("VALIDATION_FAILED, fileIds INVALID_FORMAT");
    await keep(task.id, 0, [], { fileIds: [mine.id] });
    expect((await hand(task.id, 1)).versions[0]!.files).toMatchObject([{ id: mine.id }]);
    // The same words with other files are a change.
    expect((await keep(task.id, 1, ["Without it"])).canSubmit).toBe(true);
    // The version still uses it, so the job leaves it.
    expect(await server.sql("select unused_since from app.files where id = $1", [mine.id])).toEqual([{ unused_since: null }]);
  });

  it("can be checked by the student against the criteria", async () => {
    const { task } = await make();
    await keep(task.id, 0, ["Words"]);
    const criterionId = task.content.criteria[0]!.id;
    expect(await refusal(selfCheck(task.id, 1, [{ criterionId, marks: 5 }]))).toBe("NOT_FOUND");
    await hand(task.id, 1);
    const checked = studentTaskSchema.parse(await (await selfCheck(task.id, 1, [{ criterionId, marks: 7.5 }])).json());
    expect(checked.versions[0]!.selfCheck).toEqual({ marks: [{ criterionId, marks: 7.5 }], note: "I think so" });
    expect(await refusal(selfCheck(task.id, 1, [{ criterionId, marks: 10.5 }]))).toBe("VALIDATION_FAILED, marks.0 INVALID_FORMAT");
    expect(await refusal(selfCheck(task.id, 1, [{ criterionId, marks: 1 }, { criterionId, marks: 1 }]))).toBe("VALIDATION_FAILED, marks.1 INVALID_FORMAT");
    expect(await refusal(selfCheck(task.id, 1, [{ criterionId: randomUUID(), marks: 1 }]))).toBe("VALIDATION_FAILED, marks.0 INVALID_FORMAT");
    for (const number of [2, "0", "x"]) expect(await refusal(selfCheck(task.id, number, []))).toBe("NOT_FOUND");
  });
});

describe("after the course changes", () => {
  it("a submitted work stays on its version, and a draft moves to the new one", async () => {
    const { course, task } = await make();
    const draftOnly = await registerFully(server, "work-draft@example.invalid");
    await giveCourse(server, await idOf(server, "work-draft@example.invalid"), course.id);
    await keep(task.id, 0, ["Mine"]);
    await hand(task.id, 1);
    expect((await put(task.id, 0, ["Theirs"], {}, draftOnly)).ok).toBe(true);
    const changed = await finishTask(await read(managedTaskSchema, tutor.browser, "PUT /managed-tasks/[id]", { version: task.version, content: taskLike({ title: names("New title") }) }, { id: task.id }));
    expect(changed.latest).toBe(2);
    await publishWith(tutor, admin, await managed(tutor, course.id), [{ kind: "task", id: task.id, number: 2 }]);
    const theirs = () => read(studentTaskSchema, draftOnly, "GET /tasks/[id]", undefined, { id: task.id, query });
    expect(await show(task.id)).toMatchObject({ number: 1, title: task.content.title.en });
    expect(await theirs()).toMatchObject({ number: 2, title: "New title" });
    await keep(task.id, 1, ["Mine, better"]);
    expect((await hand(task.id, 2)).versions.map(({ taskNumber }) => taskNumber)).toEqual([1, 1]);
    // The course no longer names it. What was started stays open.
    await publishWith(tutor, admin, await managed(tutor, course.id), []);
    expect(await show(task.id)).toMatchObject({ number: 1 });
    expect((await theirs()).draft.paragraphs).toMatchObject([{ text: "Theirs" }]);
    const late = await registerFully(server, "work-late@example.invalid");
    await giveCourse(server, await idOf(server, "work-late@example.invalid"), course.id);
    expect(await refusal(get(task.id, late))).toBe("NOT_FOUND");
  });

  it("a draft gets the last version that its course named while the student had access", async () => {
    const { course, task, line } = await make();
    const people = await Promise.all(["stays", "returns", "reads"].map(async (name) => {
      const email = `work-${name}@example.invalid`;
      const browser = await registerFully(server, email);
      return { browser, id: await idOf(server, email) };
    }));
    const [stays, returns, reads] = people as [(typeof people)[number], (typeof people)[number], (typeof people)[number]];
    const lines = [];
    for (const { id } of people) lines.push((await giveCourse(server, id, course.id)).lineIds[0]!);
    for (const { browser } of [stays, returns]) expect((await put(task.id, 0, ["Mine"], {}, browser)).ok).toBe(true);
    expect((await get(task.id, reads.browser)).ok).toBe(true);
    await takeCourse(server, lines[1]!);

    // Version 2 is named, nobody saves again, and then the course names none.
    await finishTask(await read(managedTaskSchema, tutor.browser, "PUT /managed-tasks/[id]", { version: task.version, content: taskLike({ title: names("New title") }) }, { id: task.id }));
    await publishWith(tutor, admin, await managed(tutor, course.id), [{ kind: "task", id: task.id, number: 2 }]);
    await publishWith(tutor, admin, await managed(tutor, course.id), []);
    await giveCourse(server, returns.id, course.id);

    const seen = ({ browser }: (typeof people)[number]) => read(studentTaskSchema, browser, "GET /tasks/[id]", undefined, { id: task.id, query });
    expect(await seen(stays)).toMatchObject({ number: 2, title: "New title", draft: { revision: 1 }, canSubmit: true });
    expect(await seen(returns)).toMatchObject({ number: 1, title: task.content.title.en });
    // Someone who only read it started nothing.
    expect(await refusal(get(task.id, reads.browser))).toBe("NOT_FOUND");
    const done = studentTaskSchema.parse(await (await submit(task.id, 1, stays.browser)).json());
    expect(done).toMatchObject({ number: 2, versions: [{ number: 1, taskNumber: 2 }] });
    await takeCourse(server, line);
  });

  it("the student still reads their own words when the access ends, and nothing of the task", async () => {
    const { task, line } = await make();
    await keep(task.id, 0, ["My essay"], { plan: "My plan" });
    await hand(task.id, 1);
    const list = async (browser = student) => (await read(writtenWorksResponseSchema, browser, "GET /written-work", undefined, { query })).items;
    const one = (browser = student) => browser.send("GET /written-work/[id]", undefined, { id: task.id, query });
    expect((await list()).map(({ taskId }) => taskId)).not.toContain(task.id);
    expect(await refusal(one())).toBe("NOT_FOUND");
    await takeCourse(server, line);
    expect((await list())[0]).toEqual({ taskId: task.id, kind: "essay", title: task.content.title.en, savedAt: expect.any(String), submittedAt: expect.any(String) });
    const reply = await (await one()).text();
    expect(writtenWorkSchema.parse(JSON.parse(reply))).toMatchObject({ draft: { plan: "My plan", paragraphs: [{ text: "My essay" }] }, versions: [{ number: 1, isLate: false, paragraphs: [{ text: "My essay" }] }] });
    for (const { en } of [task.content.prompt, task.content.guide]) expect(reply).not.toContain((en![0] as { text: string }).text);
    expect(await list(other)).toEqual([]);
    expect(await refusal(one(other))).toBe("NOT_FOUND");
  });
});

it("tasks are listed by date, and appear in the lesson and on the first page", async () => {
  await server.sql("select app.end_access(line_id) from app.course_access where withdrawn_at is null");
  const never = await make({ title: names("Never") });
  await make({ dueAfterDays: 9, title: names("Later") });
  const soon = await make({ dueAfterDays: 2, kind: "assignment", title: names("Soon") });
  const list = (more = "") => read(tasksResponseSchema, student, "GET /tasks", undefined, { query: `${query}${more}` });
  const titles = (items: Pick<StudentTask, "title">[]) => items.map(({ title }) => title);
  expect(titles((await list()).items)).toEqual(["Soon", "Later", "Never"]);
  const page = await list("&limit=2");
  expect(titles((await list(`&limit=2&cursor=${page.nextCursor}`)).items)).toEqual(["Never"]);
  expect(titles((await list("&kind=assignment")).items)).toEqual(["Soon"]);
  expect(titles((await list(`&courseId=${never.course.id}`)).items)).toEqual(["Never"]);
  const home = () => read(studentHomeSchema, student, "GET /student-home", undefined, { query });
  expect(titles((await home()).dueTasks)).toEqual(["Soon", "Later"]);
  await keep(soon.task.id, 0, ["Words"]);
  await hand(soon.task.id, 1);
  expect(titles((await home()).dueTasks)).toEqual(["Later"]);
  const lesson = await read(studentLessonSchema, student, "GET /my-courses/[courseId]/lessons/[lessonId]", undefined, { parts: { courseId: soon.course.id, lessonId: lessonsOf(soon.course)[0]!.id }, query });
  expect(lesson.tasks).toEqual([{ id: soon.task.id, title: "Soon", kind: "assignment", dueAt: expect.any(String), isSubmitted: true }]);
  const usage = (since: string) => server.sql("select tests, works from app.work_used($1, $2, now() + $3::interval)", [person, soon.course.id, since]);
  expect([await usage("-1 hour"), await usage("1 hour")]).toEqual([[{ tests: 0, works: 1 }], [{ tests: 0, works: 0 }]]);
});

it("the app's own login reaches nothing of this without the functions", async () => {
  const app = new Pool({ connectionString: server.database.runtime.href, max: 1 });
  try {
    for (const table of ["works", "work_versions", "attempts", "attempt_answers", "attempt_questions", "mistakes", "revision_tasks", "flashcards", "question_imports", "imported_questions"]) {
      await expect(app.query(`select from app.${table}`), table).rejects.toMatchObject({ code: "42501" });
    }
    for (const call of ["app.parts_of_attempt(gen_random_uuid())", "app.finish_attempt(gen_random_uuid(), true)", "app.tries_of(gen_random_uuid(), gen_random_uuid())", "app.mark_again(1)"]) {
      await expect(app.query(`select ${call}`), call).rejects.toMatchObject({ code: "42501" });
    }
    // Without a person there is nothing.
    for (const list of ["app.open_tests()", "app.open_tasks()", "app.open_mistakes()", "app.my_attempts", "app.my_flashcards", "app.my_written_work"]) {
      expect((await app.query(`select from ${list}`)).rowCount, list).toBe(0);
    }
  } finally {
    await app.end();
  }
});
