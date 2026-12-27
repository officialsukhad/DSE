import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  attemptSchema, bankQuestionSchema, cardBoxDays, flashcardSchema, flashcardsResponseSchema, mistakeSchema, mistakesResponseSchema, resultSchema,
  revisionTaskSchema, revisionTasksResponseSchema, type BankQuestion, type Flashcard, type Mistake, type QuestionContent, type RevisionTask,
} from "../../src/contracts/assessment";
import { notesResponseSchema, studentHomeSchema } from "../../src/contracts/learning";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { runJobs } from "../../src/server/jobs/run";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { actOnQuestion, addQuestion, addTest, giveCourse, lessonsOf, publishWith, questionLike, saveQuestion, startCourse, takeCourse } from "./learning-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let admin: Staff;
let student: Browser;
let other: Browser;
let person: string;
let count = 0;
const query = "?locale=en";

beforeAll(async () => {
  server = await startServer();
  tutor = await staffMember(server, "revision-tutor@example.invalid", "tutor");
  admin = await staffMember(server, "revision-admin@example.invalid", "admin");
  student = await registerFully(server, "revision-student@example.invalid");
  other = await registerFully(server, "revision-other@example.invalid");
  person = await idOf(server, "revision-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("delete from identity.attempts");
});

interface Made { course: ManagedCourse; testId: string; line: string; question: BankQuestion; topic: string }
async function make(content: Partial<QuestionContent> = {}): Promise<Made> {
  const topic = `Topic ${++count}`;
  const question = await addQuestion(tutor, { topic, ...content });
  const started = await startCourse(tutor, `revision-${count}`);
  const { id: testId } = await addTest(tutor, started.id, [question]);
  const course = await publishWith(tutor, admin, started, [{ kind: "test", id: testId, number: 1 }]);
  return { course, testId, line: (await giveCourse(server, person, course.id)).lineIds[0]!, question, topic };
}
/** Tries the test with this number, and leaves the choice empty. */
async function attempt(request: object, typed: string): Promise<string> {
  const paper = await read(attemptSchema, student, "POST /attempts", request, { query });
  for (const { parts } of paper.questions) {
    const part = parts.find(({ part: { kind } }) => kind === "number")!.part;
    await student.send("PUT /attempts/[id]/answers/[partId]", { revision: 0, answer: { kind: "number", typed }, isFlagged: false, seconds: 1 }, { id: paper.id, parts: { partId: part.id } });
  }
  await read(resultSchema, student, "POST /attempts/[id]/submit", undefined, { id: paper.id, query });
  return paper.id;
}
const tryTest = (testId: string, typed: string) => attempt({ from: "test", testId, extraPercent: 0 }, typed);
const mistakes = async (more: string, browser = student) => (await read(mistakesResponseSchema, browser, "GET /mistakes", undefined, { query: `${query}${more}` })).items;
const about = ({ topic }: Made, more = "") => mistakes(`&topic=${encodeURIComponent(topic)}${more}`);
const numberOne = (list: Mistake[]) => list.find(({ question }) => question.part.part.kind === "number");
const saveOne = ({ id, version, reason, note, isResolved }: Mistake, changes: object, browser = student) =>
  browser.send("PUT /mistakes/[id]", { version, reason, note, isResolved, ...changes }, { id, query });

describe("the Mistake Book", () => {
  it("has each wrong or missing part once, with every later try", async () => {
    const made = await make();
    const first = await tryTest(made.testId, "11");
    expect(await about(made)).toHaveLength(2);
    const [wrong] = [numberOne(await about(made))!];
    expect(wrong).toMatchObject({ topic: made.topic, timesWrong: 1, isResolved: false, tries: [{ attemptId: first, isRight: false }],
      question: { part: { outcome: "wrong", answer: { typed: "11" }, right: { value: "12" } } } });
    const second = await tryTest(made.testId, "12");
    const third = await tryTest(made.testId, "10");
    expect(numberOne(await about(made))).toMatchObject({ id: wrong.id, timesWrong: 2, question: { part: { answer: { typed: "10" } } },
      tries: [{ attemptId: third, isRight: false }, { attemptId: second, isRight: true }, { attemptId: first, isRight: false }] });
    expect(await mistakes("", other)).toEqual([]);
    expect(await refusal(saveOne(wrong, {}, other))).toBe("NOT_FOUND");
  });

  it("starts with the first wrong try", async () => {
    const made = await make();
    await tryTest(made.testId, "12");
    expect(numberOne(await about(made))).toBeUndefined();
    const wrong = await tryTest(made.testId, "1");
    expect(numberOne(await about(made))!.tries).toEqual([{ attemptId: wrong, at: expect.any(String), isRight: false }]);
  });

  it("keeps the student's reason and note, and opens again when it goes wrong again", async () => {
    const made = await make();
    await tryTest(made.testId, "11");
    const wrong = numberOne(await about(made))!;
    const saved = mistakeSchema.parse(await (await saveOne(wrong, { reason: "careless", note: "Read it twice", isResolved: true })).json());
    expect(saved).toMatchObject({ version: 2, reason: "careless", isResolved: true });
    expect(mistakeSchema.parse(await (await saveOne(wrong, { reason: "careless", note: "Read it twice", isResolved: true })).json())).toEqual(saved);
    expect(await refusal(saveOne(wrong, { reason: null }))).toBe("CONFLICT");
    expect(numberOne(await about(made))).toBeUndefined();
    expect(numberOne(await about(made, "&resolved=true&reason=careless"))!.id).toBe(wrong.id);
    await tryTest(made.testId, "12");
    expect(numberOne(await about(made, "&resolved=true"))!.id).toBe(wrong.id);
    await tryTest(made.testId, "1");
    expect(numberOne(await about(made))).toMatchObject({ id: wrong.id, note: "Read it twice", isResolved: false });
  });

  it("starts an attempt with the version that the course names now", async () => {
    const made = await make();
    await tryTest(made.testId, "11");
    const ids = (await about(made)).map(({ id }) => id);
    expect(ids).toHaveLength(2);
    expect(await refusal(student.send("POST /attempts", { from: "mistakes", mistakeIds: [...ids, randomUUID()] }, { query }))).toBe("NOT_FOUND");
    expect(await refusal(other.send("POST /attempts", { from: "mistakes", mistakeIds: ids }, { query }))).toBe("NOT_FOUND");
    // Two parts of one question are one question.
    const again = await read(attemptSchema, student, "POST /attempts", { from: "mistakes", mistakeIds: ids }, { query });
    expect(again).toMatchObject({ title: "Trying mistakes again", endsAt: null, questions: [{ id: made.question.id }] });
    await read(resultSchema, student, "POST /attempts/[id]/submit", undefined, { id: again.id, query });
    expect(numberOne(await about(made))!.timesWrong).toBe(2);
    await takeCourse(server, made.line);
    expect(await about(made)).toEqual([]);
    expect(await refusal(student.send("POST /attempts", { from: "mistakes", mistakeIds: ids }, { query }))).toBe("NOT_FOUND");
  });

  it("follows a corrected answer key, and keeps the student's words", async () => {
    const made = await make();
    const rightAfter = await tryTest(made.testId, "13");
    const wrong = numberOne(await about(made))!;
    await saveOne(wrong, { note: "I am sure that it is 13" });
    const task = await read(revisionTaskSchema, student, "POST /revision-tasks", { id: randomUUID(), title: "Ask", dueOn: null, about: { kind: "mistake", mistakeId: wrong.id } });
    const correct = async (answer: string) => {
      const now = await read(bankQuestionSchema, tutor.browser, "GET /bank-questions/[id]", undefined, { id: made.question.id });
      const content = { ...now.content, parts: now.content.parts.map((part) => (part.kind === "number" ? { ...part, answer } : part)) };
      await actOnQuestion(tutor, await saveQuestion(tutor, now, content), "correct");
      await runJobs();
    };
    await correct("13");
    expect(numberOne(await about(made))).toBeUndefined();
    const notes = await read(notesResponseSchema, student, "GET /notes", undefined, { query });
    expect(notes.items).toMatchObject([{ kind: "note", text: "I am sure that it is 13", place: { kind: "none" } }]);
    expect((await read(revisionTasksResponseSchema, student, "GET /revision-tasks")).items.find(({ id }) => id === task.id)).toMatchObject({ title: "Ask", version: 2, about: { kind: "none" } });
    await correct("14");
    expect(numberOne(await about(made))).toMatchObject({ timesWrong: 1, tries: [{ attemptId: rightAfter }] });
  });
});

describe("revision tasks", () => {
  const list = async (more = "") => (await read(revisionTasksResponseSchema, student, "GET /revision-tasks", undefined, { query: more })).items;
  const task = (changes: Partial<RevisionTask> = {}) => ({ id: randomUUID(), title: "Revise", dueOn: null, about: { kind: "none" as const }, ...changes });
  const add = (changes?: Partial<RevisionTask>) => read(revisionTaskSchema, student, "POST /revision-tasks", task(changes));
  const put = ({ id, version, title, dueOn, isDone }: RevisionTask, changes: object = {}, browser = student) =>
    browser.send("PUT /revision-tasks/[id]", { version, title, dueOn, isDone, ...changes }, { id });
  beforeEach(() => server.sql("delete from app.revision_tasks"));

  it("are listed by date, and done ones last", async () => {
    const later = await add({ dueOn: "2027-02-01" });
    const never = await add();
    const soon = await add({ dueOn: "2027-01-05" });
    const done = revisionTaskSchema.parse(await (await put(await add({ dueOn: "2027-01-01" }), { isDone: true })).json());
    expect((await list()).map(({ id }) => id)).toEqual([soon.id, later.id, never.id, done.id]);
    expect((await list("?done=true")).map(({ id }) => id)).toEqual([done.id]);
    const page = await read(revisionTasksResponseSchema, student, "GET /revision-tasks", undefined, { query: "?limit=2" });
    expect((await list(`?limit=2&cursor=${page.nextCursor}`)).map(({ id }) => id)).toEqual([never.id, done.id]);
    expect((await read(studentHomeSchema, student, "GET /student-home", undefined, { query })).revisionTasks).toEqual(
      [soon, later, never].map(({ id, title, dueOn }) => ({ id, title, dueOn })));
  });

  it("are made once, changed by version, and private", async () => {
    const body = task();
    const all = await Promise.all([1, 2].map(() => read(revisionTaskSchema, student, "POST /revision-tasks", body)));
    expect(all[0]).toEqual(all[1]);
    const saved = revisionTaskSchema.parse(await (await put(all[0]!, { title: "New" })).json());
    expect(revisionTaskSchema.parse(await (await put(all[0]!, { title: "New" })).json())).toEqual(saved);
    expect(await refusal(put(all[0]!, { title: "Other" }))).toBe("CONFLICT");
    expect(await refusal(put(saved, {}, other))).toBe("NOT_FOUND");
    expect((await other.send("DELETE /revision-tasks/[id]", undefined, { id: body.id })).status).toBe(204);
    expect(await list()).toHaveLength(1);
    for (let time = 0; time < 2; time += 1) expect((await student.send("DELETE /revision-tasks/[id]", undefined, { id: body.id })).status).toBe(204);
    expect(await list()).toEqual([]);
  });

  it("are about something that the student can open, and once for each mistake", async () => {
    const made = await make();
    const attemptId = await tryTest(made.testId, "11");
    const mistakeId = numberOne(await about(made))!.id;
    const lesson = { kind: "lesson" as const, courseId: made.course.id, lessonId: lessonsOf(made.course)[0]!.id };
    for (const one of [{ kind: "attempt" as const, attemptId }, lesson]) expect((await add({ about: one })).about).toEqual(one);
    const [first, second] = await Promise.all([1, 2].map(() => add({ about: { kind: "mistake", mistakeId } })));
    expect(first!.id).toBe(second!.id);
    const done = revisionTaskSchema.parse(await (await put(first!, { isDone: true })).json());
    expect((await add({ about: { kind: "mistake", mistakeId } })).id).not.toBe(done.id);
    expect(await refusal(put(done, { isDone: false }))).toBe("CONFLICT");
    for (const one of [{ kind: "mistake", mistakeId }, { kind: "attempt", attemptId }, lesson]) {
      expect(await refusal(other.send("POST /revision-tasks", { ...task(), about: one }))).toBe("NOT_FOUND");
    }
  });

  it("are at most 1,000", async () => {
    await server.sql("insert into app.revision_tasks (person_id, id, title, about) select $1, gen_random_uuid(), 'Made up', 'none' from generate_series(1, 1000)", [person]);
    expect(await refusal(student.send("POST /revision-tasks", task()))).toBe("ACTION_FORBIDDEN");
  });
});

describe("flashcards", () => {
  const card = (changes: Partial<Flashcard> = {}) => ({ id: randomUUID(), front: "x²=9", back: "3 or -3", subject: null, topic: null, noteId: null, ...changes });
  const add = (changes?: Partial<Flashcard>) => read(flashcardSchema, student, "POST /flashcards", card(changes));
  const rate = ({ id, version }: Flashcard, rating: string, browser = student, key?: string) => browser.send("POST /flashcards/[id]/ratings", { version, rating }, { id, key });
  const list = (more = "") => read(flashcardsResponseSchema, student, "GET /flashcards", undefined, { query: more });
  const day = (after: number) => new Date(Date.now() + 8 * 3_600_000 + after * 86_400_000).toISOString().slice(0, 10);
  beforeEach(() => server.sql("delete from app.flashcards"));

  it("move between boxes as agreed", async () => {
    let now = await add();
    expect(now).toMatchObject({ box: 0, dueOn: day(0), lastRating: null, version: 1 });
    for (const [rating, box] of [["hard", 1], ["good", 2], ["easy", 4], ["hard", 4], ["easy", 6], ["easy", 7], ["good", 7], ["again", 0], ["good", 1]] as const) {
      now = flashcardSchema.parse(await (await rate(now, rating)).json());
      expect(now, rating).toMatchObject({ box, dueOn: day(cardBoxDays[box]), lastRating: rating });
    }
  });

  it("are rated once, and refuse an older version", async () => {
    const made = await add();
    const key = randomUUID();
    const first = flashcardSchema.parse(await (await rate(made, "good", student, key)).json());
    expect(flashcardSchema.parse(await (await rate(made, "good", student, key)).json())).toEqual(first);
    expect(await refusal(rate(made, "good"))).toBe("CONFLICT");
    expect(await refusal(rate(first, "good", other))).toBe("NOT_FOUND");
    const saved = await read(flashcardSchema, student, "PUT /flashcards/[id]", { version: 2, front: "New", back: "Back", subject: null, topic: "Roots" }, { id: made.id });
    expect(saved).toMatchObject({ version: 3, box: 1, dueOn: first.dueOn, front: "New" });
  });

  it("are listed when they are due, and found by their words", async () => {
    const [old, today, later] = [await add({ front: "100% old" }), await add({ topic: "Roots" }), await add()];
    await server.sql("update app.flashcards set due_on = due_on - 3 where id = $1", [old.id]);
    await rate(later, "good");
    const due = await list("?due=true&limit=1");
    expect(due).toMatchObject({ dueCount: 2, items: [{ id: old.id }] });
    expect((await list(`?due=true&limit=1&cursor=${due.nextCursor}`)).items.map(({ id }) => id)).toEqual([today.id]);
    expect((await list()).items.map(({ id }) => id)).toEqual([later.id, today.id, old.id]);
    expect((await list("?q=100%25")).items.map(({ id }) => id)).toEqual([old.id]);
    expect((await read(studentHomeSchema, student, "GET /student-home", undefined, { query })).cardsDue).toBe(2);
  });

  it("are made once, from the student's own note, and at most 5,000", async () => {
    const body = card();
    expect(await read(flashcardSchema, student, "POST /flashcards", body)).toEqual(await read(flashcardSchema, student, "POST /flashcards", body));
    expect(await refusal(student.send("POST /flashcards", { ...body, front: "Another" }))).toBe("CONFLICT");
    expect((await read(flashcardSchema, other, "POST /flashcards", { ...body, front: "Mine" })).front).toBe("Mine");
    expect(await refusal(student.send("POST /flashcards", card({ noteId: randomUUID() })))).toBe("NOT_FOUND");
    expect(await refusal(student.send("POST /flashcards", card({ subject: "no-such-subject" })))).toBe("VALIDATION_FAILED, subject INVALID_FORMAT");
    const noteId = randomUUID();
    expect((await student.send("POST /notes", { id: noteId, kind: "note", text: "Roots", colour: "yellow", folderId: null, place: { kind: "none" } }, { query })).status).toBe(201);
    const made = await add({ noteId });
    await student.send("DELETE /notes/[id]", undefined, { id: noteId });
    expect((await list()).items.find(({ id }) => id === made.id)!.noteId).toBeNull();
    for (let time = 0; time < 2; time += 1) expect((await student.send("DELETE /flashcards/[id]", undefined, { id: made.id })).status).toBe(204);
    await server.sql("insert into app.flashcards (person_id, id, front, back, due_on) select $1, gen_random_uuid(), 'a', 'b', now() from generate_series(1, 5000)", [person]);
    expect(await refusal(student.send("POST /flashcards", card()))).toBe("ACTION_FORBIDDEN");
  });
});

it("a written answer never enters the Mistake Book", async () => {
  const [, , written] = questionLike().parts;
  const made = await make({ parts: [written!] });
  const paper = await read(attemptSchema, student, "POST /attempts", { from: "test", testId: made.testId, extraPercent: 0 }, { query });
  await read(resultSchema, student, "POST /attempts/[id]/submit", undefined, { id: paper.id, query });
  expect(await about(made)).toEqual([]);
});
