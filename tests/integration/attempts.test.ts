import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  attemptSchema, attemptsResponseSchema, bankQuestionSchema, practiceTopicsResponseSchema, resultSchema, savedAnswerSchema, testsResponseSchema,
  type Answer, type Attempt, type BankQuestion, type QuestionContent, type TestContent,
} from "../../src/contracts/assessment";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import { studentHomeSchema, studentLessonSchema } from "../../src/contracts/learning";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { png, sendFile } from "./file-records";
import { actOnQuestion, addQuestion, addTest, giveCourse, lessonsOf, names, markAgain, publishWith, questionLike, saveQuestion, startCourse, takeCourse, words } from "./learning-records";
import { managed, read, refreshProof, refusal, type Staff } from "./publishing-people";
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
  tutor = await staffMember(server, "attempt-tutor@example.invalid", "tutor");
  admin = await staffMember(server, "attempt-admin@example.invalid", "admin");
  student = await registerFully(server, "attempt-student@example.invalid");
  other = await registerFully(server, "attempt-other@example.invalid");
  person = await idOf(server, "attempt-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("delete from identity.attempts");
});

interface Made { course: ManagedCourse; testId: string; line: string; questions: BankQuestion[] }
/** A course with one test that the student has. */
async function make(changes: Partial<TestContent> = {}, questions?: BankQuestion[]): Promise<Made> {
  const started = await startCourse(tutor, `attempts-${++count}`);
  const used = questions ?? [await addQuestion(tutor)];
  const test = await addTest(tutor, started.id, used, changes);
  const course = await publishWith(tutor, admin, started, [{ kind: "test", id: test.id, number: 1 }]);
  const line = (await giveCourse(server, person, course.id)).lineIds[0]!;
  return { course, testId: test.id, line, questions: used };
}
const start = (testId: string, extraPercent = 0, browser = student, key?: string) =>
  browser.send("POST /attempts", { from: "test", testId, extraPercent }, { query, key });
const begin = (testId: string, extraPercent = 0) => read(attemptSchema, student, "POST /attempts", { from: "test", testId, extraPercent }, { query });
const open = (id: string, browser = student) => browser.send("GET /attempts/[id]", undefined, { id, query });
const put = (id: string, partId: string, answer: Answer | null, revision = 0, more = {}, browser = student) =>
  browser.send("PUT /attempts/[id]/answers/[partId]", { revision, answer, isFlagged: false, seconds: 5, ...more }, { id, parts: { partId } });
const submit = (id: string, browser = student) => browser.send("POST /attempts/[id]/submit", undefined, { id, query });
const finish = (id: string) => read(resultSchema, student, "POST /attempts/[id]/submit", undefined, { id, query });
const result = (id: string, browser = student) => browser.send("GET /attempts/[id]/result", undefined, { id, query });
const readResult = (id: string) => read(resultSchema, student, "GET /attempts/[id]/result", undefined, { id, query });
const selfMark = (id: string, partId: string, marks: number) => student.send("PUT /attempts/[id]/self-marks/[partId]", { marks }, { id, parts: { partId }, query });
const parts = ({ questions }: Attempt) => questions.flatMap((question) => question.parts.map(({ part }) => part));
const rightIds = ({ content }: BankQuestion) => (content.parts[0] as { correctIds: string[] }).correctIds;
const written = (text: string, fileIds: string[] = []): Answer => ({ kind: "written", text, fileIds });

/** Its trigger refuses this, so it is off for the moment. */
async function past(id: string) {
  await server.sql("alter table app.attempts disable trigger fixed");
  await server.sql("update app.attempts set started_at = started_at - interval '1 day', ends_at = ends_at - interval '1 day' where id = $1", [id]);
  await server.sql("alter table app.attempts enable trigger fixed");
}

describe("an attempt", () => {
  it("never shows an answer key before it is submitted", async () => {
    const content = questionLike();
    const [choice, number, open_] = content.parts;
    const secret = "SECRET-WORDS";
    const picture = await sendFile(tutor.browser, { purpose: "questionPicture", name: "shown.png", type: "image/png", bytes: png() });
    const hidden = await sendFile(tutor.browser, { purpose: "questionPicture", name: "hidden.png", type: "image/png", bytes: png() });
    const question = await addQuestion(tutor, {
      topic: "Hidden", stem: { en: [{ kind: "picture", fileId: picture.id, alt: "A graph" }], "zh-HK": [{ kind: "picture", fileId: picture.id, alt: "圖" }] },
      parts: [
        { ...choice!, explanation: words(secret) } as QuestionContent["parts"][number],
        { ...number!, answer: "987654.5", tolerance: "0.125", explanation: words(secret) } as QuestionContent["parts"][number],
        { ...open_!, explanation: words(secret), guide: { en: [{ kind: "picture", fileId: hidden.id, alt: secret }], "zh-HK": [{ kind: "picture", fileId: hidden.id, alt: secret }] } } as QuestionContent["parts"][number],
      ],
    });
    const { testId, course } = await make({}, [question]);
    const replies: string[] = [];
    const attempt = await start(testId);
    replies.push(await attempt.text());
    const paper = attemptSchema.parse(JSON.parse(replies[0]!));
    const [one, two, three] = parts(paper);
    const correct = rightIds(question)[0]!;
    const wrong = (one as { options: { id: string }[] }).options.find(({ id }) => id !== correct)!.id;
    for (const answer of [put(paper.id, one!.id, { kind: "choice", optionIds: [wrong] }), put(paper.id, two!.id, { kind: "number", typed: "1" }), put(paper.id, three!.id, written("Mine"))]) replies.push(await (await answer).text());
    for (const answer of [open(paper.id), result(paper.id), student.send("GET /attempts", undefined, { query }), student.send("GET /tests", undefined, { query }), student.send("GET /student-home", undefined, { query }),
      student.send("GET /my-courses/[courseId]/lessons/[lessonId]", undefined, { parts: { courseId: course.id, lessonId: lessonsOf(course)[0]!.id }, query })]) replies.push(await (await answer).text());
    for (const reply of replies) {
      for (const word of [secret, "987654.5", "0.125", hidden.id, "correctIds", "tolerance", "guide", "explanation", "isRight", "outcome"]) expect(reply).not.toContain(word);
    }
    // The right option is one of those shown, and nothing says which.
    expect(replies[0]!.split(correct)).toHaveLength(2);
    const file = (id: string) => student.send("GET /files/[id]/content", undefined, { id });
    expect((await file(picture.id)).ok).toBe(true);
    expect(await refusal(file(hidden.id))).toBe("NOT_FOUND");
    await finish(paper.id);
    expect((await file(hidden.id)).ok).toBe(true);
    expect(await refusal(other.send("GET /files/[id]/content", undefined, { id: picture.id }))).toBe("NOT_FOUND");
  });

  it("is marked by the server, with exact numbers", async () => {
    const [choice, number, open_] = questionLike().parts;
    const question = await addQuestion(tutor, { parts: [choice!, { ...number!, answer: "0.3", tolerance: "0.1" } as never, open_!] });
    const plain = await addQuestion(tutor, { topic: "Large numbers", parts: [{ ...questionLike().parts[1]!, answer: "-1200", tolerance: "0", marks: 3 } as never] });
    const { testId } = await make({}, [question, plain]);
    const attempt = await begin(testId);
    const [one, two, three, four] = parts(attempt);
    expect(attempt).toMatchObject({ state: "open", endsAt: null, extraPercent: 0 });
    expect(savedAnswerSchema.parse(await (await put(attempt.id, one!.id, { kind: "choice", optionIds: rightIds(question) })).json())).toMatchObject({ revision: 1 });
    // 0.4 - 0.3 is more than 0.1 in binary fractions.
    await put(attempt.id, two!.id, { kind: "number", typed: "０．４" });
    await put(attempt.id, three!.id, written("My steps"));
    await put(attempt.id, four!.id, { kind: "number", typed: "−1,200" });
    const done = await finish(attempt.id);
    expect(done).toMatchObject({ state: "final", endedByTime: false, marks: 5, outOf: 5, selfMarks: 0, selfOutOf: 2, correction: null, canRetry: true,
      topics: [{ topic: "Quadratic equations", marks: 2, outOf: 2 }, { topic: "Large numbers", marks: 3, outOf: 3 }] });
    expect(done.questions[0]!.lesson).toMatchObject({ courseId: expect.any(String) });
    expect(done.questions[0]!.parts.map(({ outcome, marks }) => [outcome, marks])).toEqual([["right", 1], ["right", 1], ["notMarked", null]]);
    expect(done.questions[0]!.parts[2]!.guide).not.toBeNull();
    const marked = resultSchema.parse(await (await selfMark(attempt.id, three!.id, 1.5)).json());
    expect(marked).toMatchObject({ marks: 5, selfMarks: 1.5, selfOutOf: 2 });
    expect(marked.questions[0]!.parts[2]).toMatchObject({ outcome: "selfMarked", marks: 1.5 });
    expect(await refusal(selfMark(attempt.id, three!.id, 2.5))).toBe("VALIDATION_FAILED, marks INVALID_FORMAT");
    expect(await refusal(selfMark(attempt.id, one!.id, 1))).toBe("ACTION_FORBIDDEN");
  });

  it("needs every right option and no other", async () => {
    const [choice] = questionLike().parts;
    const options = Array.from({ length: 3 }, (_, index) => ({ id: randomUUID(), content: words(`Option ${index}`) }));
    const ids = options.map(({ id }) => id);
    const question = await addQuestion(tutor, { parts: [{ ...choice!, options, correctIds: ids.slice(0, 2) } as never] });
    const { testId } = await make({}, [question]);
    for (const [optionIds, marks] of [[[ids[1], ids[0]], 1], [[ids[0]], 0], [ids, 0], [[], 0]] as [string[], number][]) {
      const attempt = await begin(testId);
      const [part] = parts(attempt);
      expect(part).toMatchObject({ chooseMany: true });
      await put(attempt.id, part!.id, { kind: "choice", optionIds });
      expect((await finish(attempt.id)).marks).toBe(marks);
    }
  });

  it("refuses an answer that does not fit its part", async () => {
    const { testId } = await make();
    const attempt = await begin(testId);
    const [one, two, three] = parts(attempt);
    expect(await refusal(put(attempt.id, one!.id, { kind: "number", typed: "1" }))).toBe("VALIDATION_FAILED, answer.kind INVALID_FORMAT");
    expect(await refusal(put(attempt.id, one!.id, { kind: "choice", optionIds: [randomUUID()] }))).toBe("VALIDATION_FAILED, answer.optionIds INVALID_FORMAT");
    for (const typed of ["", "twelve", "1,20", "1.2.3", "1e5", "--1", "."]) expect(await refusal(put(attempt.id, two!.id, { kind: "number", typed }))).toBe("VALIDATION_FAILED, answer.typed INVALID_FORMAT");
    expect(await refusal(put(attempt.id, three!.id, written("", [randomUUID()])))).toBe("VALIDATION_FAILED, answer.fileIds INVALID_FORMAT");
    expect(await refusal(put(attempt.id, randomUUID(), null))).toBe("NOT_FOUND");
  });

  it("keeps two tabs apart, and takes the same save twice", async () => {
    const { testId } = await make();
    const { id, questions } = await begin(testId);
    const part = questions[0]!.parts[1]!.part.id;
    const both = await Promise.all([put(id, part, { kind: "number", typed: "1" }), put(id, part, { kind: "number", typed: "2" })]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const saved = savedAnswerSchema.parse(await both.find(({ ok }) => ok)!.json());
    expect(savedAnswerSchema.parse(await (await put(id, part, saved.answer)).json())).toEqual(saved);
    expect(await refusal(put(id, part, null))).toBe("CONFLICT");
    expect(savedAnswerSchema.parse(await (await put(id, part, null, 1, { isFlagged: true })).json())).toMatchObject({ revision: 2, answer: null, isFlagged: true });
    expect((await read(attemptSchema, student, "GET /attempts/[id]", undefined, { id, query })).questions[0]!.parts[1]).toMatchObject({ revision: 2, isFlagged: true });
  });

  it("without a limit has no number of tries left, before and after a try", async () => {
    const { testId } = await make({ attempts: null });
    const listed = async () => (await read(testsResponseSchema, student, "GET /tests", undefined, { query })).items.find(({ id }) => id === testId);
    expect(await listed()).toMatchObject({ attemptsLeft: null });
    const { id } = await begin(testId);
    await finish(id);
    expect(await listed()).toMatchObject({ attemptsLeft: null, lastAttemptId: id });
  });

  it("is open once for each test, and only as often as allowed", async () => {
    const { testId } = await make({ attempts: 2 });
    const all = await Promise.all(Array.from({ length: 5 }, () => start(testId)));
    expect(all.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409]);
    const { id } = attemptSchema.parse(await all.find(({ ok }) => ok)!.json());
    const listed = async () => (await read(testsResponseSchema, student, "GET /tests", undefined, { query })).items.find((test) => test.id === testId);
    expect(await listed()).toMatchObject({ attemptsLeft: 1, openAttemptId: id, lastAttemptId: null, questions: 1, marks: 4 });
    expect((await finish(id)).canRetry).toBe(true);
    const key = randomUUID();
    const second = attemptSchema.parse(await (await start(testId, 0, student, key)).json());
    expect(attemptSchema.parse(await (await start(testId, 0, student, key)).json()).id).toBe(second.id);
    expect((await finish(second.id)).canRetry).toBe(false);
    expect(await refusal(start(testId))).toBe("ACTION_FORBIDDEN");
    expect(await listed()).toMatchObject({ attemptsLeft: 0, openAttemptId: null, lastAttemptId: second.id });
  });

  it("is submitted once, however many ask at the same time", async () => {
    const { testId, questions } = await make();
    const attempt = await begin(testId);
    await put(attempt.id, parts(attempt)[0]!.id, { kind: "choice", optionIds: rightIds(questions[0]!) });
    expect(await refusal(result(attempt.id))).toBe("CONFLICT");
    const all = await Promise.all(Array.from({ length: 10 }, () => finish(attempt.id)));
    expect(new Set(all.map((one) => JSON.stringify(one))).size).toBe(1);
    expect(all[0]).toMatchObject({ marks: 1, outOf: 2 });
    expect(await refusal(open(attempt.id))).toBe("CONFLICT");
    expect(await refusal(put(attempt.id, parts(attempt)[1]!.id, { kind: "number", typed: "12" }))).toBe("CONFLICT");
    await expect(server.sql("update app.attempt_answers set answer = null where attempt_id = $1", [attempt.id])).rejects.toMatchObject({ code: "23514" });
    await expect(server.sql("update app.attempts set submitted_at = now() where id = $1", [attempt.id])).rejects.toMatchObject({ code: "23514" });
  });

  it("belongs to one student", async () => {
    const { testId } = await make();
    const { id, questions } = await begin(testId);
    const part = questions[0]!.parts[1]!.part.id;
    for (const answer of [start(testId, 0, other), open(id, other), put(id, part, null, 0, {}, other), submit(id, other), result(id, other)]) expect(await refusal(answer)).toBe("NOT_FOUND");
    expect(await refusal(open(id, tutor.browser))).toBe("ACTION_FORBIDDEN");
  });
});

describe("the time of a test", () => {
  const timed = { kind: "mock", minutes: 60 } as const;

  it("is the server's, with the extra time that the student chose", async () => {
    const { testId } = await make(timed);
    const attempt = await begin(testId, 25);
    expect(attempt.extraPercent).toBe(25);
    expect(Date.parse(attempt.endsAt!) - Date.parse(attempt.startedAt)).toBe(75 * 60_000);
    expect((await finish(attempt.id)).extraPercent).toBe(25);
  });

  it("ends with the answers that were saved, and takes no later one", async () => {
    const { testId, questions } = await make({ ...timed, attempts: 2 });
    const attempt = await begin(testId);
    const [one, two] = parts(attempt);
    await put(attempt.id, one!.id, { kind: "choice", optionIds: rightIds(questions[0]!) });
    await past(attempt.id);
    expect(await refusal(put(attempt.id, two!.id, { kind: "number", typed: "12" }))).toBe("ACTION_FORBIDDEN");
    // Reading it submits it, also when the reply is a refusal.
    expect(await refusal(open(attempt.id))).toBe("CONFLICT");
    const [row] = await server.sql("select submitted_at = ends_at as exact, ended_by_time from app.attempts where id = $1", [attempt.id]);
    expect(row).toEqual({ exact: true, ended_by_time: true });
    expect(await readResult(attempt.id)).toMatchObject({ endedByTime: true, marks: 1 });
    // Whoever submitted it.
    expect(await refusal(put(attempt.id, two!.id, { kind: "number", typed: "12" }))).toBe("ACTION_FORBIDDEN");
    expect((await start(testId)).status).toBe(201);
  });

  it("is over 10 seconds after its end", async () => {
    const { testId } = await make(timed);
    const attempt = await begin(testId);
    const shift = async (seconds: number) => {
      await server.sql("alter table app.attempts disable trigger fixed");
      await server.sql("update app.attempts set started_at = now() - interval '1 hour', ends_at = clock_timestamp() - make_interval(secs => $2) where id = $1", [attempt.id, seconds]);
      await server.sql("alter table app.attempts enable trigger fixed");
    };
    const part = parts(attempt)[1]!.id;
    await shift(4);
    expect((await put(attempt.id, part, { kind: "number", typed: "12" })).ok).toBe(true);
    expect((await open(attempt.id)).ok).toBe(true);
    await shift(11);
    expect(await refusal(put(attempt.id, part, null, 1))).toBe("ACTION_FORBIDDEN");
    const all = await Promise.all([submit(attempt.id), result(attempt.id), student.send("GET /attempts", undefined, { query }), student.send("GET /student-home", undefined, { query })]);
    expect(all.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    expect(await readResult(attempt.id)).toMatchObject({ endedByTime: true, marks: 1 });
  });
});

describe("practice", () => {
  it("takes each question once, from the student's own practice tests", async () => {
    const topic = `Practice ${randomUUID()}`;
    const questions = await Promise.all([1, 2, 3].map(() => addQuestion(tutor, { topic })));
    const mock = await addQuestion(tutor, { topic });
    const one = await make({}, questions.slice(0, 2));
    const two = await make({}, questions.slice(1));
    await make({ kind: "mock", minutes: 30 }, [mock]);
    const topics = await read(practiceTopicsResponseSchema, student, "GET /practice-topics", undefined, { query });
    expect(topics.items.find((item) => item.topic === topic)).toMatchObject({ questions: 3 });
    expect((await read(practiceTopicsResponseSchema, other, "GET /practice-topics", undefined, { query })).items).toEqual([]);
    const practice = { from: "practice", subject: mock.content.subject, topics: [topic], difficulty: null, count: 10 };
    expect(await refusal(student.send("POST /attempts", { ...practice, difficulty: "hard" }, { query }))).toBe("NOT_FOUND");
    expect((await read(attemptSchema, student, "POST /attempts", { ...practice, count: 2 }, { query })).questions).toHaveLength(2);
    const attempt = await read(attemptSchema, student, "POST /attempts", practice, { query });
    expect(attempt.questions.map(({ id }) => id).sort()).toEqual(questions.map(({ id }) => id).sort());
    expect(attempt).toMatchObject({ endsAt: null, instructions: null });
    expect(await finish(attempt.id)).toMatchObject({ testId: null, canRetry: false });
    // It mixes two courses, so both must be open.
    await takeCourse(server, two.line);
    expect(await refusal(result(attempt.id))).toBe("NOT_FOUND");
    const list = await read(attemptsResponseSchema, student, "GET /attempts", undefined, { query });
    expect(list.items.find(({ id }) => id === attempt.id)).toMatchObject({ canOpen: false, marks: 0, state: "final" });
    expect((await start(one.testId)).status).toBe(201);
  });
});

describe("after a change", () => {
  it("an old attempt stays open when the course no longer names the test, until the access ends", async () => {
    const { course, testId, line } = await make();
    const attempt = await begin(testId);
    await publishWith(tutor, admin, await managed(tutor, course.id), []);
    expect((await open(attempt.id)).ok).toBe(true);
    await finish(attempt.id);
    expect((await readResult(attempt.id)).canRetry).toBe(false);
    expect(await refusal(start(testId))).toBe("NOT_FOUND");
    await takeCourse(server, line);
    for (const answer of [result(attempt.id), submit(attempt.id), open(attempt.id)]) expect(await refusal(answer)).toBe("NOT_FOUND");
  });

  it("a corrected answer key marks submitted attempts again, and tells those whose marks changed", async () => {
    const { testId, questions: [question] } = await make();
    const answer = async (typed: string) => {
      const attempt = await begin(testId);
      await put(attempt.id, parts(attempt)[1]!.id, { kind: "number", typed });
      return attempt.id;
    };
    const wronged = await answer("13");
    await finish(wronged);
    const same = await answer("7");
    await finish(same);
    const running = await answer("13");
    const content = { ...question!.content, parts: question!.content.parts.map((part) => (part.kind === "number" ? { ...part, answer: "13" } : part)) };
    expect(bankQuestionSchema.parse(await actOnQuestion(tutor, await saveQuestion(tutor, await read(bankQuestionSchema, tutor.browser, "GET /bank-questions/[id]", undefined, { id: question!.id }), content), "correct"))).toMatchObject({ latest: 2 });
    await markAgain(server);
    expect(await readResult(wronged)).toMatchObject({ marks: 1, correction: { marksBefore: 0 } });
    expect(await readResult(same)).toMatchObject({ marks: 0, correction: null });
    expect(await finish(running)).toMatchObject({ marks: 1, correction: null });
    await markAgain(server);
    const notices = await read(notificationsResponseSchema, student, "GET /notifications", undefined, { query });
    expect(notices.items.map(({ notice }) => notice).filter(({ kind }) => kind === "resultCorrected")).toEqual([{ kind: "resultCorrected", attemptId: wronged, title: expect.any(String) }]);
    expect(await server.sql("select count(*)::int as left from app.question_corrections where done_at is null")).toEqual([{ left: 0 }]);
  });

  it("a correction ends, however many parts a person marked", async () => {
    const { testId, questions: [question] } = await make();
    const number = async () => {
      const attempt = await begin(testId);
      await put(attempt.id, parts(attempt)[1]!.id, { kind: "number", typed: "13" });
      await finish(attempt.id);
      return attempt.id;
    };
    const first = await number();
    // As a person would have marked the written part of each, once staff help is built. There are more of them than one round takes.
    await server.sql(
      `with copies as (
        insert into app.attempts select (jsonb_populate_record(attempts, jsonb_build_object('id', gen_random_uuid()))).* from app.attempts, generate_series(1, 29) where id = $1 returning id
      ), asked as (
        insert into app.attempt_questions select (jsonb_populate_record(questions, jsonb_build_object('attempt_id', copies.id))).* from app.attempt_questions questions, copies where attempt_id = $1
      )
      insert into app.attempt_answers select (jsonb_populate_record(answers, jsonb_build_object('attempt_id', copies.id))).* from app.attempt_answers answers, copies where attempt_id = $1`,
      [first],
    );
    await server.sql("alter table app.attempt_answers disable trigger step");
    await server.sql("update app.attempt_answers set outcome = 'marked', marks = 0.5 where part_id in (select id from app.question_parts where question_id = $1) and outcome in ('notMarked', 'unanswered')", [question!.id]);
    await server.sql("alter table app.attempt_answers enable trigger step");
    const content = { ...question!.content, parts: question!.content.parts.map((part) => (part.kind === "number" ? { ...part, answer: "13" } : part)) };
    await actOnQuestion(tutor, await saveQuestion(tutor, await read(bankQuestionSchema, tutor.browser, "GET /bank-questions/[id]", undefined, { id: question!.id }), content), "correct");
    await markAgain(server);
    const of = "from app.attempt_answers join app.attempts on attempts.id = attempt_id where test_id = $1";
    expect(await server.sql(`select count(*)::int as right ${of} and outcome = 'right'`, [testId])).toEqual([{ right: 30 }]);
    expect((await server.sql<{ kept: number }>(`select count(*)::int as kept ${of} and outcome = 'marked' and attempt_answers.marks = 0.5`, [testId]))[0]!.kept).toBeGreaterThanOrEqual(30);
  });

  it("refuses characters that cannot be kept, instead of failing", async () => {
    const { testId } = await make();
    const attempt = await begin(testId);
    const part = parts(attempt).find(({ kind }) => kind === "written") ?? parts(attempt)[1]!;
    for (const text of ["a\u0000b", "half \ud83d"]) expect(await refusal(put(attempt.id, part.id, written(text)))).toBe("VALIDATION_FAILED, answer.text INVALID_FORMAT");
  });

  it("files of a written answer stay with the student", async () => {
    const [, , open_] = questionLike().parts;
    const { testId } = await make({}, [await addQuestion(tutor, { parts: [{ ...open_!, canAttach: true } as never] })]);
    const attempt = await begin(testId);
    const part = parts(attempt)[0]!.id;
    const file = await sendFile(student, { purpose: "studentWork", name: "steps.png", type: "image/png", bytes: png() });
    const foreign = await sendFile(other, { purpose: "studentWork", name: "steps.png", type: "image/png", bytes: png() });
    expect(await refusal(put(attempt.id, part, written("", [foreign.id])))).toBe("VALIDATION_FAILED, answer.fileIds INVALID_FORMAT");
    expect((await put(attempt.id, part, written("", [file.id]))).ok).toBe(true);
    expect(await refusal(other.send("GET /files/[id]/content", undefined, { id: file.id }))).toBe("NOT_FOUND");
    expect((await finish(attempt.id)).questions[0]!.parts[0]).toMatchObject({ outcome: "notMarked", answer: { fileIds: [file.id] } });
  });
});

it("tests and results appear in the lesson and on the first page", async () => {
  const { course, testId } = await make({ title: names("First page") });
  const lesson = () => read(studentLessonSchema, student, "GET /my-courses/[courseId]/lessons/[lessonId]", undefined, { parts: { courseId: course.id, lessonId: lessonsOf(course)[0]!.id }, query });
  expect((await lesson()).tests).toEqual([{ id: testId, title: "First page", minutes: null, lastAttemptId: null }]);
  const { id } = await begin(testId);
  const home = () => read(studentHomeSchema, student, "GET /student-home", undefined, { query });
  expect((await home()).openAttempts).toContainEqual({ attemptId: id, title: "First page", endsAt: null });
  await finish(id);
  expect((await lesson()).tests[0]!.lastAttemptId).toBe(id);
  expect((await home()).recentResults[0]).toEqual({ attemptId: id, title: "First page", marks: 0, outOf: 2 });
});
