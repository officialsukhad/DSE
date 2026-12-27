import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bankQuestionSchema, bankQuestionsResponseSchema, managedTestSchema, managedTestsResponseSchema, type BankQuestion, type QuestionContent } from "../../src/contracts/assessment";
import { materialReviewSchema } from "../../src/contracts/material-review";
import { exampleTest } from "../support/learning-examples";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { png, sendFile } from "./file-records";
import { actOnQuestion, actOnTest, addQuestion, addTest, publishWith, questionLike, saveQuestion, startCourse, withMaterials, words } from "./learning-records";
import { act, managed, read, refreshProof, refusal, save, sendAction, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let otherTutor: Staff;
let admin: Staff;
let student: Browser;
let count = 0;

beforeAll(async () => {
  server = await startServer();
  tutor = await staffMember(server, "bank-tutor@example.invalid", "tutor");
  otherTutor = await staffMember(server, "bank-other@example.invalid", "tutor");
  admin = await staffMember(server, "bank-admin@example.invalid", "admin");
  student = await registerFully(server, "bank-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const course = (owner = tutor) => startCourse(owner, `questions-${++count}`);
const post = (content: unknown, browser = tutor.browser, key?: string) => browser.send("POST /bank-questions", { content }, { key });
const make = (content: QuestionContent) => read(bankQuestionSchema, tutor.browser, "POST /bank-questions", { content });
const get = (id: string, browser = tutor.browser) => browser.send("GET /bank-questions/[id]", undefined, { id });
const sendAct = ({ id, version }: BankQuestion, action: string, browser = tutor.browser, more = {}) =>
  browser.send("POST /bank-questions/[id]/actions", { action, version, ...more }, { id });
const change = (content: QuestionContent, index: number, changes: object): QuestionContent =>
  ({ ...content, parts: content.parts.map((part, place) => (place === index ? { ...part, ...changes } : part)) as QuestionContent["parts"] });

describe("a question", () => {
  it("has a draft and finished versions, and is made once", async () => {
    const content = questionLike();
    const key = randomUUID();
    const first = bankQuestionSchema.parse(await (await post(content, undefined, key)).json());
    expect(first).toMatchObject({ version: 1, latest: null, hasChanges: true, isUsed: false, content });
    expect(bankQuestionSchema.parse(await (await post(content, undefined, key)).json()).id).toBe(first.id);
    const finished = await actOnQuestion(tutor, first, "finish");
    expect(finished).toMatchObject({ version: 2, latest: 1, hasChanges: false });
    expect(await refusal(sendAct(finished, "finish"))).toBe("CONFLICT");
    const changed = await saveQuestion(tutor, finished, { ...content, topic: "Another" });
    expect(changed).toMatchObject({ version: 3, latest: 1, hasChanges: true });
    expect(await saveQuestion(tutor, finished, { ...content, topic: "Another" })).toEqual(changed);
    expect(await refusal(tutor.browser.send("PUT /bank-questions/[id]", { version: 2, content }, { id: first.id }))).toBe("CONFLICT");
    await expect(server.sql("update app.question_versions set content = '{}'")).rejects.toMatchObject({ code: "23514" });
  });

  it("names everything that keeps it from being finished", async () => {
    const content = questionLike({ rights: { kind: "licensed", note: "" }, stem: { en: [{ kind: "text", text: "Only English" }], "zh-HK": [] } });
    const draft = await make({
      ...content,
      parts: [
        { ...content.parts[0]!, correctIds: [randomUUID()] } as QuestionContent["parts"][number],
        { ...content.parts[1]!, tolerance: "-1", prompt: { en: null, "zh-HK": null } } as QuestionContent["parts"][number],
        { ...content.parts[2]!, guide: { ...words("a"), en: [] } } as QuestionContent["parts"][number],
      ],
    });
    expect(await refusal(sendAct(draft, "finish"))).toBe(
      "VALIDATION_FAILED, parts.0.correctIds INVALID_FORMAT, parts.1.prompt.en REQUIRED, parts.1.prompt.zh-HK REQUIRED, parts.1.tolerance INVALID_FORMAT, parts.2.guide.en REQUIRED, rights.note REQUIRED, stem.zh-HK REQUIRED",
    );
    expect(await refusal(sendAct(await make(questionLike({ parts: [{ ...content.parts[1]!, id: randomUUID(), prompt: { en: null, "zh-HK": null }, explanation: { en: null, "zh-HK": null } }], stem: { en: null, "zh-HK": null } })), "finish")))
      .toBe("VALIDATION_FAILED, parts.0.prompt.en REQUIRED");
  });

  it("may be in one language only", async () => {
    const only = (part: { en: unknown }) => ({ ...part, en: null });
    const [, number] = questionLike().parts;
    const question = await addQuestion(tutor, { stem: { en: null, "zh-HK": words("題").en }, parts: [{ ...number!, prompt: { en: null, "zh-HK": words("題").en }, explanation: only(number!.explanation) as never }] });
    expect(question.latest).toBe(1);
  });

  it("keeps its parts for ever", async () => {
    const content = questionLike();
    const mine = await make(content);
    const first = `VALIDATION_FAILED, parts.0.id ALREADY_USED, parts.1.id ALREADY_USED, parts.2.id ALREADY_USED`;
    expect(await refusal(post(content))).toBe(first);
    expect(await refusal(post(content, otherTutor.browser))).toBe(first);
    // Also one that is no longer in the draft.
    await saveQuestion(tutor, mine, questionLike());
    expect(await refusal(post(content))).toBe(first);
    const shared = questionLike();
    const both = await Promise.all([post(shared), post(shared, otherTutor.browser)]);
    expect(both.filter(({ ok }) => ok)).toHaveLength(1);
  });

  it("belongs to its tutor alone", async () => {
    const question = await addQuestion(tutor);
    for (const answer of [get(question.id, otherTutor.browser), sendAct(question, "archive", otherTutor.browser),
      otherTutor.browser.send("PUT /bank-questions/[id]", { version: question.version, content: question.content }, { id: question.id })]) expect(await refusal(answer)).toBe("NOT_FOUND");
    for (const browser of [student, admin.browser]) expect(await refusal(get(question.id, browser))).toBe("FORBIDDEN");
    expect(await refusal(post({ ...questionLike(), subject: "no-such-subject" }))).toBe("VALIDATION_FAILED, subject INVALID_FORMAT");
  });

  it("is found in the list", async () => {
    const topic = `Topic ${randomUUID()}`;
    const [, number, written] = questionLike().parts;
    const one = await addQuestion(tutor, { topic, difficulty: "hard", parts: [number!], stem: words("Sum of 100% cubes") });
    const two = await make(questionLike({ topic, parts: [{ ...written!, guide: words("secret scheme") } as never] }));
    const list = async (query: string) => bankQuestionsResponseSchema.parse(await (await tutor.browser.send("GET /bank-questions", undefined, { query: `?topic=${encodeURIComponent(topic)}${query}` })).json());
    const ids = async (query: string) => (await list(query)).items.map(({ id }) => id);
    expect((await list("")).items).toMatchObject([
      { id: two.id, kinds: ["written"], marks: 2, latest: null }, { id: one.id, kinds: ["number"], marks: 1, latest: 1, excerpt: { en: "Sum of 100% cubes", "zh-HK": "Sum of 100% cubes（中文）" } },
    ]);
    expect(await ids("&kind=number")).toEqual([one.id]);
    expect(await ids("&difficulty=easy")).toEqual([two.id]);
    expect(await ids("&q=100%25%20CUBES")).toEqual([one.id]);
    expect(await ids("&q=secret")).toEqual([]);
    const page = await list("&limit=1");
    expect(await ids(`&limit=1&cursor=${page.nextCursor}`)).toEqual([one.id]);
    const archived = await actOnQuestion(tutor, two, "archive");
    expect([await ids(""), await ids("&archived=true")]).toEqual([[one.id], [two.id]]);
    expect(await refusal(tutor.browser.send("PUT /bank-questions/[id]", { version: archived.version, content: { ...archived.content, topic: "New" } }, { id: two.id }))).toBe("ACTION_FORBIDDEN");
    expect(await actOnQuestion(tutor, archived, "unarchive")).toMatchObject({ archived: false });
  });
});

describe("a correction", () => {
  it("changes only the right answers and explanations, needs proof, and is recorded", async () => {
    const question = await addQuestion(tutor);
    const correct = (now: BankQuestion) => sendAct(now, "correct", tutor.browser, { reason: "The key was wrong" });
    expect(await refusal(correct(question))).toBe("CONFLICT");
    let draft = await saveQuestion(tutor, question, change(question.content, 1, { answer: "13", prompt: words("Another question") }));
    expect(await refusal(correct(draft))).toBe("ACTION_FORBIDDEN");
    draft = await saveQuestion(tutor, draft, change(question.content, 2, { guide: words("Another scheme") }));
    expect(await refusal(correct(draft))).toBe("ACTION_FORBIDDEN");
    draft = await saveQuestion(tutor, draft, change(change(question.content, 1, { answer: "13", tolerance: "0.5", explanation: words("New") }), 0, { correctIds: [(question.content.parts[0] as { options: { id: string }[] }).options[0]!.id] }));
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 hour'");
    expect(await refusal(correct(draft))).toBe("PASSWORD_REQUIRED");
    await refreshProof(server);
    const corrected = await actOnQuestion(tutor, draft, "correct");
    expect(corrected).toMatchObject({ latest: 2, hasChanges: false });
    const again = await actOnQuestion(tutor, await saveQuestion(tutor, corrected, change(corrected.content, 1, { answer: "14" })), "correct");
    const plain = await actOnQuestion(tutor, await saveQuestion(tutor, again, { ...again.content, topic: "New" }), "finish");
    expect(await server.sql("select number, corrected_by from app.question_versions where question_id = $1 order by number", [plain.id])).toEqual([
      { number: 1, corrected_by: 3 }, { number: 2, corrected_by: 3 }, { number: 3, corrected_by: null }, { number: 4, corrected_by: null },
    ]);
    expect(await server.sql("select number, reason from app.question_corrections where question_id = $1 order by number", [plain.id])).toEqual([
      { number: 2, reason: "The key was wrong" }, { number: 3, reason: "The key was wrong" },
    ]);
    expect(await server.sql("select count(*)::integer as count from app.audit_events where record_id = $1 and action = 'question.correct'", [plain.id])).toEqual([{ count: 2 }]);
  });

  it("is refused without a recent password", async () => {
    const question = await addQuestion(tutor);
    const draft = await saveQuestion(tutor, question, change(question.content, 1, { answer: "13" }));
    await expect(server.sql("select app.act_on_question($1, 'correct', $2, 'a', false, 'a')", [question.id, draft.version])).rejects.toMatchObject({ code: "DS404" });
    const pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
    try {
      const client = await pool.connect();
      await client.query("begin");
      await client.query("select set_config('app.person_id', $1, true)", [tutor.id]);
      await expect(client.query("select app.act_on_question($1, 'correct', $2, 'a', false, 'a')", [question.id, draft.version])).rejects.toMatchObject({ code: "DS401" });
      client.release();
    } finally {
      await pool.end();
    }
  });
});

describe("a test", () => {
  const finish = async (content: object, courseId: string, owner = tutor) => {
    const draft = await read(managedTestSchema, owner.browser, "POST /managed-tests", { courseId, content: { ...exampleTest.content, ...content } });
    return owner.browser.send("POST /managed-tests/[id]/actions", { action: "finish", version: draft.version }, { id: draft.id });
  };

  it("freezes finished questions of its tutor", async () => {
    const { id: courseId } = await course();
    const [question, theirs, draft, archived] = [await addQuestion(tutor), await addQuestion(otherTutor), await make(questionLike()), await addQuestion(tutor)];
    await actOnQuestion(tutor, archived, "archive");
    expect(await refusal(finish({ questions: [] }, courseId))).toBe("VALIDATION_FAILED, questions REQUIRED");
    const names = [question, theirs, draft, archived].map(({ id }) => ({ id, number: 1 }));
    expect(await refusal(finish({ questions: names }, courseId))).toBe("VALIDATION_FAILED, questions.1 INVALID_FORMAT, questions.2 INVALID_FORMAT, questions.3 INVALID_FORMAT");
    expect(await refusal(finish({ questions: [{ id: question.id, number: 2 }] }, courseId))).toBe("VALIDATION_FAILED, questions.0 INVALID_FORMAT");
    expect(await refusal(finish({ questions: names.slice(0, 1), writtenMarkedBy: "staff" }, courseId))).toBe("VALIDATION_FAILED, writtenMarkedBy INVALID_FORMAT");
    const test = await addTest(tutor, courseId, [question]);
    expect(test).toMatchObject({ latest: 1, hasChanges: false, marks: 4 });
    const { items } = managedTestsResponseSchema.parse(await (await tutor.browser.send("GET /managed-tests", undefined, { query: `?courseId=${courseId}` })).json());
    expect(items.find(({ id }) => id === test.id)).toMatchObject({ kind: "practice", questions: 1, marks: 4 });
    // It keeps a question that was archived later.
    await actOnQuestion(tutor, question, "archive");
    const changed = await read(managedTestSchema, tutor.browser, "PUT /managed-tests/[id]", { version: test.version, content: { ...test.content, shuffle: true } }, { id: test.id });
    expect((await actOnTest(tutor, changed, "finish")).latest).toBe(2);
  });

  it("belongs to its tutor alone, and is shown to whoever approves it, with the answers as they are now", async () => {
    const start = await course();
    const picture = await sendFile(tutor.browser, { purpose: "questionPicture", bytes: png(), type: "image/png" });
    const hidden = await sendFile(tutor.browser, { purpose: "questionPicture", bytes: png(), type: "image/png" });
    const show = (fileId: string) => ({ en: [{ kind: "picture" as const, fileId, alt: "A made-up picture" }], "zh-HK": null });
    const [, number] = questionLike().parts;
    const question = await addQuestion(tutor, { stem: show(picture.id), parts: [{ ...number!, prompt: { ...words("a"), "zh-HK": null }, explanation: show(hidden.id) }] });
    const [test, unnamed] = [await addTest(tutor, start.id, [question]), await addTest(tutor, start.id, [question])];
    for (const answer of [otherTutor.browser.send("GET /managed-tests/[id]", undefined, { id: test.id }), otherTutor.browser.send("GET /managed-tests", undefined, { query: `?courseId=${start.id}` })]) {
      expect(await refusal(answer)).toBe("NOT_FOUND");
    }
    const content = (id: string, browser: Browser) => browser.send("GET /files/[id]/content", undefined, { id });
    expect(await refusal(content(picture.id, admin.browser))).toBe("NOT_FOUND");
    const saved = await save(tutor, start, withMaterials(start.content, [{ kind: "test", id: test.id, number: 1 }]));
    await act(tutor, saved, "submit");
    const review = (id: string, browser = admin.browser) => browser.send("GET /managed-courses/[id]/materials/[materialId]", undefined, { id: start.id, parts: { materialId: id } });
    const seen = materialReviewSchema.parse(await (await review(test.id)).json());
    expect(seen).toMatchObject({ kind: "test", number: 1, test: { marks: 1 }, questions: [{ id: question.id, number: 1, content: question.content }] });
    expect(await refusal(review(unnamed.id))).toBe("NOT_FOUND");
    for (const { id } of [picture, hidden]) {
      expect((await content(id, admin.browser)).status).toBe(200);
      for (const browser of [student, otherTutor.browser]) expect(await refusal(content(id, browser))).toBe("NOT_FOUND");
    }
    await actOnQuestion(tutor, await saveQuestion(tutor, question, change(question.content, 0, { answer: "99" })), "correct");
    expect(materialReviewSchema.parse(await (await review(test.id)).json())).toMatchObject({ questions: [{ number: 1, content: { parts: [{ answer: "99" }] } }] });
  });

  it("cannot be archived while the course names it", async () => {
    const start = await course();
    const test = await addTest(tutor, start.id, [await addQuestion(tutor)]);
    await publishWith(tutor, admin, start, [{ kind: "test", id: test.id, number: 1 }]);
    expect(await refusal(tutor.browser.send("POST /managed-tests/[id]/actions", { action: "archive", version: test.version }, { id: test.id }))).toBe("ACTION_FORBIDDEN");
    const other = await course();
    await save(tutor, other, withMaterials(other.content, [{ kind: "test", id: test.id, number: 1 }]));
    expect(await refusal(sendAction(tutor, await managed(tutor, other.id), "submit"))).toBe("VALIDATION_FAILED, modules.0.lessons.0.materials INVALID_FORMAT");
  });
});

describe("the web app's login", () => {
  it("reads no table, and nothing without a person", async () => {
    const pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
    try {
      for (const table of ["bank_questions", "question_versions", "question_parts", "question_corrections", "test_questions"]) {
        await expect(pool.query(`select * from app.${table}`)).rejects.toMatchObject({ code: "42501" });
      }
      const [{ id, number }] = await server.sql<{ id: string; number: number }>("select test_id as id, test_number as number from app.test_questions limit 1") as [{ id: string; number: number }];
      expect((await pool.query("select * from app.managed_questions")).rows).toEqual([]);
      expect((await pool.query("select * from app.review_questions($1, $2)", [id, number])).rows).toEqual([]);
    } finally {
      await pool.end();
    }
  });
});
