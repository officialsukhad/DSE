import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attemptsResponseSchema, managedTestSchema, mistakesResponseSchema, questionImportSchema, savedAnswerSchema, type BankPart, type BankQuestion } from "../../src/contracts/assessment";
import {
  dailyGameSchema, gameAttemptSchema, gameHintResponseSchema, gameHistoryResponseSchema, gameQuestionContentSchema, gameQuestionSchema, gameQuestionsResponseSchema, gameResultSchema, gameSetSchema, gameSetsResponseSchema,
  type GameAttempt, type GameQuestion,
} from "../../src/contracts/daily-game";
import type { ManagedCourse } from "../../src/contracts/publishing";
import { exampleTest } from "../support/learning-examples";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { png, sendFile } from "./file-records";
import { actOnQuestion, addQuestion, addTest, giveCourse, publishWith, questionLike, saveQuestion, startCourse, takeCourse, words } from "./learning-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let second: Staff;
let editor: Staff;
let admin: Staff;
let student: Browser;
let other: Browser;
let person: string;
let course: ManagedCourse;
let line: string;
const query = "?locale=en";
/** The course of the examples. */
let subject: string;

beforeAll(async () => {
  server = await startServer();
  [tutor, second, editor, admin] = [
    await staffMember(server, "game-tutor@example.invalid", "tutor"), await staffMember(server, "game-second@example.invalid", "tutor"),
    await staffMember(server, "game-editor@example.invalid", "content"), await staffMember(server, "game-admin@example.invalid", "admin"),
  ];
  [student, other] = [await registerFully(server, "game-student@example.invalid"), await registerFully(server, "game-other@example.invalid")];
  person = await idOf(server, "game-student@example.invalid");
  course = await publishWith(tutor, admin, await startCourse(tutor, "game-course", { includes: ["dailyGame"] }));
  subject = course.content.subject;
  line = (await giveCourse(server, person, course.id)).lineIds[0]!;
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

/** Finished questions with one part, of two topics in turn. */
async function add(count: number, owner = tutor): Promise<BankQuestion[]> {
  const made: BankQuestion[] = [];
  for (let i = 0; i < count; i += 1) {
    const [choice, number] = questionLike().parts as [BankPart, BankPart];
    made.push(await addQuestion(owner, { topic: i % 2 ? "Geometry" : "Algebra", parts: [i % 2 ? number : choice] }));
  }
  return made;
}
const offer = ({ browser }: { browser: Browser }, questions: readonly { id: string }[]) => browser.send("POST /game-questions", { from: "questions", questionIds: questions.map(({ id }) => id) });
const list = async ({ browser }: { browser: Browser }, more = "") => (await read(gameQuestionsResponseSchema, browser, "GET /game-questions", undefined, { query: `?limit=100${more}` })).items;
const gameOf = async (question: { id: string }) => (await list(editor)).find((game) => game.question.id === question.id)!;
const decide = ({ browser }: { browser: Browser }, action: string, games: readonly Pick<GameQuestion, "id" | "version">[]) =>
  browser.send("POST /game-questions/decisions", { action, items: games.map(({ id, version }) => ({ id, version })), note: null });
/** Questions that the game can use. */
async function stock(count: number, action = "approve"): Promise<BankQuestion[]> {
  const questions = await add(count);
  expect((await offer(tutor, questions)).status).toBe(204);
  const decided = await decide(editor, action, await Promise.all(questions.map(gameOf)));
  expect(decided.status, await decided.clone().text()).toBe(204);
  return questions;
}
const today = async (browser = student) => read(dailyGameSchema, browser, "GET /daily-game", undefined, { query });
const start = (browser = student) => browser.send("POST /game-attempts", { subject }, { query });
const open = (id: string, browser = student) => browser.send("GET /game-attempts/[id]", undefined, { id, query });
const put = (game: Pick<GameAttempt, "id">, partId: string, answer: object, revision = 0, browser = student) =>
  browser.send("PUT /game-attempts/[id]/answers/[partId]", { revision, answer }, { id: game.id, parts: { partId } });
const finish = (id: string, browser = student) => browser.send("POST /game-attempts/[id]/finish", undefined, { parts: { id }, query });
const result = (id: string, browser = student) => browser.send("GET /game-attempts/[id]/result", undefined, { parts: { id }, query });
const hint = (game: Pick<GameAttempt, "id">, questionId: string, browser = student) => browser.send("POST /game-attempts/[id]/questions/[questionId]/hint", undefined, { parts: { id: game.id, questionId }, query });
const day = async (away = 0) => (await server.sql<{ day: string }>("select to_char(app.today_in_hong_kong() + $1::integer, 'YYYY-MM-DD') as day", [away]))[0]!.day;
/** Changes what never changes by itself. */
async function force(table: string, change: string): Promise<void> {
  await server.sql(`alter table app.${table} disable trigger user`);
  await server.sql(change);
  await server.sql(`alter table app.${table} enable trigger user`);
}
/** As if everything until now was a day earlier. */
async function pass(): Promise<void> {
  await server.sql("update app.game_sets set day = day - 1 where day <= app.today_in_hong_kong()");
  await force("attempts", "update app.attempts set game_day = game_day - 1, started_at = started_at - interval '1 day', ends_at = ends_at - interval '1 day', submitted_at = submitted_at - interval '1 day' where source = 'game'");
}

describe("the questions of the game", () => {
  it("are offered by their tutor, finished, with one part that the server marks, and all or none", async () => {
    const [good] = await add(1);
    const whole = await addQuestion(tutor);
    const [theirs] = await add(1, second);
    expect(await refusal(offer(tutor, [good!, whole, theirs!]))).toBe("VALIDATION_FAILED, questionIds.1 INVALID_FORMAT, questionIds.2 INVALID_FORMAT");
    expect(await list(tutor)).toEqual([]);
    for (const nobody of [{ browser: student }, admin]) expect(await refusal(offer(nobody, [good!]))).toBe("FORBIDDEN");
    expect((await offer(tutor, [good!])).status).toBe(204);
    const [game] = await list(tutor);
    expect(game).toMatchObject({ question: { id: good!.id, topic: "Algebra", kinds: ["choice"], marks: 1 }, state: "waiting", isBilingual: true, isInTest: false, usedOn: null, canDecide: false });
    expect(await list(second)).toEqual([]);
    expect(await list(admin)).toMatchObject([{ canDecide: true, authorName: game!.authorName }]);

    // Whoever approves it reads all of it, as it was when it was offered.
    const readAll = (who: { browser: Browser }) => who.browser.send("GET /game-questions/[id]", undefined, { id: game!.id });
    for (const who of [tutor, editor, admin]) expect(gameQuestionContentSchema.parse(await (await readAll(who)).json())).toEqual({ content: good!.content });
    expect(await refusal(readAll(second))).toBe("NOT_FOUND");
    expect(await refusal(readAll({ browser: student }))).toBe("FORBIDDEN");

    // The hint may not give it away.
    const save = (text: string, version = 1, { browser } = tutor) => browser.send("PUT /game-questions/[id]/hint", { version, hint: { en: text, "zh-HK": null } }, { parts: { id: game!.id } });
    expect(await refusal(save("It is 3."))).toBe("VALIDATION_FAILED, hint.en INVALID_FORMAT");
    expect(await refusal(save("Think", 1, second))).toBe("NOT_FOUND");
    expect(gameQuestionSchema.parse(await (await save("Think of 33 and squares")).json())).toMatchObject({ version: 2, hint: { en: "Think of 33 and squares" } });
    expect(await refusal(save("Another"))).toBe("CONFLICT");

    expect(await refusal(decide(tutor, "approve", [game!]))).toBe("FORBIDDEN");
    expect(await refusal(decide(editor, "approve", [game!]))).toBe("CONFLICT");
    const both = await Promise.all([editor, admin].map((who) => decide(who, "approve", [{ ...game!, version: 2 }])));
    expect(both.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect(await refusal(save("Too late", 3))).toBe("ACTION_FORBIDDEN");
    expect((await save("Squares", 3, editor)).status).toBe(200);
    expect((await decide(editor, "withdraw", [{ ...game!, version: 4 }])).status).toBe(204);
  });

  it("are in both languages before they are approved", async () => {
    const [choice] = questionLike().parts as [BankPart];
    const english = { en: words("Only English").en, "zh-HK": null };
    const [one] = await add(1);
    const alone = await addQuestion(tutor, { stem: { en: null, "zh-HK": null }, parts: [{ ...choice, prompt: english, explanation: { en: null, "zh-HK": null }, options: (choice as Extract<BankPart, { kind: "choice" }>).options.map(({ id }) => ({ id, content: english })) } as BankPart] });
    await offer(tutor, [one!, alone]);
    expect(await gameOf(alone)).toMatchObject({ isBilingual: false });
    expect(await refusal(decide(editor, "approve", [await gameOf(one!), await gameOf(alone)]))).toBe("VALIDATION_FAILED, items.1 INVALID_FORMAT");
    expect((await gameOf(one!)).state).toBe("waiting");
    expect((await decide(editor, "refuse", [await gameOf(one!), await gameOf(alone)])).status).toBe(204);
  });

  it("are never those of a test, whichever comes first", async () => {
    const [inTest, inGame] = await add(2) as [BankQuestion, BankQuestion];
    const started = await startCourse(tutor, "game-tests");
    await addTest(tutor, started.id, [inTest]);
    expect(await refusal(offer(tutor, [inTest]))).toBe("VALIDATION_FAILED, questionIds.0 INVALID_FORMAT");
    await offer(tutor, [inGame]);
    const test = await read(managedTestSchema, tutor.browser, "POST /managed-tests", { courseId: started.id, content: { ...exampleTest.content, questions: [{ id: inGame.id, number: 1 }] } });
    const end = () => tutor.browser.send("POST /managed-tests/[id]/actions", { action: "finish", version: test.version }, { id: test.id });
    expect(await refusal(end())).toBe("VALIDATION_FAILED, questions.0 INVALID_FORMAT");
    expect((await decide(editor, "refuse", [await gameOf(inGame)])).status).toBe(204);
    // Both at once: only one of them gets it.
    const together = await Promise.all([end(), offer(tutor, [inGame])]);
    expect(together.filter(({ ok }) => ok)).toHaveLength(1);
  });

  it("can come from an import, with a picture and a day", async () => {
    const picture = await sendFile(tutor.browser, { purpose: "questionPicture", name: "graph.png", type: "image/png", bytes: png() });
    const planned = await day(5);
    const header = "external_id,domain,subject,locale,translation_group,type,prompt,options_json,answer_json,explanation,difficulty,source_rights,status,media_id,schedule_date";
    const row = (id: string, locale: string, text: string) => `${id},Graphs,${subject},${locale},g1,number,${text},,"{""value"":""7""}",,easy,ownWork,ready,${picture.id}: A made-up graph,${planned}`;
    const file = await sendFile(tutor.browser, { purpose: "questionImport", name: "game.csv", type: "text/csv", bytes: Buffer.from([header, row("g-1", "en", "Read it"), row("g-2", "zh-HK", "讀圖")].join("\n")) });
    const checked = await read(questionImportSchema, tutor.browser, "POST /question-imports", { fileId: file.id });
    expect(checked).toMatchObject({ state: "checked", canCommit: true, problems: [] });
    expect(await refusal(tutor.browser.send("POST /game-questions", { from: "import", importId: checked.id }))).toBe("VALIDATION_FAILED, importId INVALID_FORMAT");
    const saved = await read(questionImportSchema, tutor.browser, "POST /question-imports/[id]/commit", { version: checked.version, hash: checked.hash }, { parts: { id: checked.id } });
    expect(saved.state).toBe("committed");
    for (let i = 0; i < 2; i += 1) expect((await tutor.browser.send("POST /game-questions", { from: "import", importId: saved.id })).status).toBe(204);
    const [game] = await list(editor, `&importId=${saved.id}`);
    expect(game).toMatchObject({ question: { topic: "Graphs", kinds: ["number"] }, state: "waiting" });
    // The editor sees its picture, and another tutor does not.
    expect((await editor.browser.send("GET /files/[id]", undefined, { id: picture.id })).status).toBe(200);
    expect(await refusal(second.browser.send("GET /files/[id]", undefined, { id: picture.id }))).toBe("NOT_FOUND");
    expect((await decide(editor, "approve", [game!])).status).toBe(204);
    expect(await gameOf(game!.question)).toMatchObject({ usedOn: planned });
    expect(await read(gameSetsResponseSchema, editor.browser, "GET /game-sets", undefined, { query: `?subject=${subject}&from=${planned}&to=${planned}` })).toMatchObject({
      items: [{ state: "short", questions: [{ id: game!.id, topic: "Graphs" }] }],
    });
    // Withdrawing takes it out of that day.
    expect((await decide(editor, "withdraw", [await gameOf(game!.question)])).status).toBe(204);
    expect((await gameOf(game!.question)).usedOn).toBeNull();
  });
});

describe("a day", () => {
  it("has no game without enough questions, then the same one for everyone", async () => {
    expect(await today(other)).toMatchObject({ items: [] });
    expect(await today()).toMatchObject({ day: await day(), items: [{ subject, state: "noSet", questions: null, attemptId: null, streakDays: 0 }] });
    expect(await refusal(start())).toBe("ACTION_FORBIDDEN");
    await stock(4);
    await stock(1, "reserve");
    const seen = await Promise.all([today(), today()]);
    expect(seen[0]).toMatchObject({ items: [{ state: "ready", questions: 5 }] });
    expect(await refusal(start(other))).toBe("NOT_FOUND");
    const made = await Promise.all([start(), start()]);
    const [one, two] = await Promise.all(made.map(async (response) => gameAttemptSchema.parse(await response.json())));
    expect(one!.id).toBe(two!.id);
    expect(new Set(one!.questions.map(({ topic }) => topic)).size).toBe(2);
    expect(await today()).toMatchObject({ items: [{ state: "open", attemptId: one!.id }] });
    const third = await registerFully(server, "game-third@example.invalid");
    await giveCourse(server, await idOf(server, "game-third@example.invalid"), course.id);
    expect(gameAttemptSchema.parse(await (await start(third)).json()).questions.map(({ question }) => question.id)).toEqual(one!.questions.map(({ question }) => question.id));

    // It is no attempt of a test, and nothing about the answers is in it.
    expect((await read(attemptsResponseSchema, student, "GET /attempts", undefined, { query })).items).toEqual([]);
    expect(await refusal(student.send("GET /attempts/[id]", undefined, { id: one!.id, query }))).toBe("NOT_FOUND");
    expect(await refusal(student.send("POST /attempts/[id]/submit", undefined, { id: one!.id, query }))).toBe("NOT_FOUND");
    for (const word of ["correct", "answer\":\"", "explanation", "outcome", "tolerance"]) expect(JSON.stringify(one)).not.toContain(word);
    for (const request of [open(one!.id, other), result(one!.id, other), finish(one!.id, other), hint(one!, one!.questions[0]!.question.id, other), put(one!, one!.questions[0]!.question.parts[0]!.part.id, { kind: "number", typed: "1" }, 0, other)]) {
      expect(await refusal(request)).toBe("NOT_FOUND");
    }
  });

  it("is answered, with hints, and finished once", async () => {
    const game = gameAttemptSchema.parse(await (await start()).json());
    const numbers = game.questions.filter(({ question }) => question.parts[0]!.part.kind === "number");
    const choices = game.questions.filter(({ question }) => question.parts[0]!.part.kind === "choice");
    const [first] = numbers;
    const partId = first!.question.parts[0]!.part.id;
    expect(savedAnswerSchema.parse(await (await put(game, partId, { kind: "number", typed: "12" })).json())).toMatchObject({ revision: 1 });
    expect((await put(game, partId, { kind: "number", typed: "12" })).status).toBe(200);
    expect(await refusal(put(game, partId, { kind: "number", typed: "13" }))).toBe("CONFLICT");
    expect(await refusal(put(game, randomUUID(), { kind: "number", typed: "13" }))).toBe("NOT_FOUND");
    expect(await refusal(hint(game, first!.question.id))).toBe("NOT_FOUND");
    await server.sql(`update app.game_questions set hint = '{"en": "Multiply", "zh-HK": "相乘"}' where question_id = $1`, [first!.question.id]);
    expect(gameAttemptSchema.parse(await (await open(game.id)).json()).questions.find(({ question }) => question.id === first!.question.id)).toMatchObject({ hasHint: true, hint: null });
    for (let i = 0; i < 2; i += 1) expect(gameHintResponseSchema.parse(await (await hint(game, first!.question.id)).json())).toEqual({ hint: "Multiply" });
    expect(await refusal(result(game.id))).toBe("CONFLICT");

    const ended = await Promise.all([finish(game.id), finish(game.id)]);
    const [one, two] = await Promise.all(ended.map(async (response) => gameResultSchema.parse(await response.json())));
    expect(one).toEqual(two);
    expect(one).toMatchObject({ marks: 1, outOf: 5, hintsUsed: 1, endedByMidnight: false, streakDays: 1, questions: expect.any(Array) });
    expect(one!.questions).toHaveLength(5);
    expect(await refusal(put(game, partId, { kind: "number", typed: "13" }, 1))).toBe("CONFLICT");
    expect(await refusal(open(game.id))).toBe("CONFLICT");
    expect(await today()).toMatchObject({ items: [{ state: "done", streakDays: 1, bestStreakDays: 1 }] });
    expect((await read(mistakesResponseSchema, student, "GET /mistakes", undefined, { query })).items).toHaveLength(4);
    expect(choices.length + numbers.length).toBe(5);

    // A key that was wrong is repaired here too.
    const question = await server.sql<{ id: string }>("select id from app.bank_questions where id = $1", [first!.question.id]);
    const bank = await read((await import("../../src/contracts/assessment")).bankQuestionSchema, tutor.browser, "GET /bank-questions/[id]", undefined, { id: question[0]!.id });
    await actOnQuestion(tutor, await saveQuestion(tutor, bank, { ...bank.content, parts: bank.content.parts.map((part) => ({ ...part, answer: "13" })) as BankPart[] }), "correct");
    await (await import("./learning-records")).markAgain(server);
    expect(gameResultSchema.parse(await (await result(game.id)).json())).toMatchObject({ marks: 0 });
  });

  it("ends at midnight with the answers it had, and the streak goes on", async () => {
    await pass();
    await stock(5);
    expect(await today()).toMatchObject({ items: [{ state: "ready", streakDays: 1 }] });
    const game = gameAttemptSchema.parse(await (await start()).json());
    const [{ part }] = game.questions[0]!.question.parts as [GameAttempt["questions"][number]["question"]["parts"][number]];
    const answer = part.kind === "choice" ? { kind: "choice", optionIds: [part.options[1]!.id] } : { kind: "number", typed: "12" };
    await put(game, part.id, answer);
    await pass();
    expect(await refusal(put(game, part.id, answer, 1))).toBe("CONFLICT");
    expect(gameResultSchema.parse(await (await result(game.id)).json())).toMatchObject({ endedByMidnight: true, marks: 1, streakDays: 2 });
    // A day without a set breaks nothing, and one that was missed does.
    expect(await today()).toMatchObject({ items: [{ state: "noSet", streakDays: 2 }] });
    await pass();
    await stock(5);
    expect(await today()).toMatchObject({ items: [{ state: "ready", streakDays: 2, bestStreakDays: 2 }] });
    await pass();
    expect(await today()).toMatchObject({ items: [{ streakDays: 0, bestStreakDays: 2 }] });
    const history = await read(gameHistoryResponseSchema, student, "GET /game-attempts", undefined, { query: `${query}&limit=1` });
    expect(history).toMatchObject({ items: [{ attemptId: game.id, marks: 1, outOf: 5 }], nextCursor: expect.any(String) });
    expect((await read(gameHistoryResponseSchema, student, "GET /game-attempts", undefined, { query: `${query}&cursor=${history.nextCursor}` })).items).toHaveLength(1);
  });

  it("is closed when the access or the game is", async () => {
    await stock(5);
    const game = gameAttemptSchema.parse(await (await start()).json());
    await server.sql("update app.site_settings set game_open = false");
    expect(await refusal(student.send("GET /daily-game", undefined, { query }))).toBe("FEATURE_UNAVAILABLE");
    await server.sql("update app.site_settings set game_open = true");
    await takeCourse(server, line);
    expect(await today()).toMatchObject({ items: [] });
    for (const request of [open(game.id), start(), finish(game.id), put(game, game.questions[0]!.question.parts[0]!.part.id, { kind: "number", typed: "1" })]) expect(await refusal(request)).toBe("NOT_FOUND");
    // What was finished stays.
    const [old] = (await read(gameHistoryResponseSchema, student, "GET /game-attempts", undefined, { query })).items;
    expect((await result(old!.attemptId)).status).toBe(200);
  });
});

describe("the calendar", () => {
  it("is an editor's, until the day begins, and uses a question once", async () => {
    const games = await Promise.all((await stock(6)).map(gameOf));
    const [first, next] = [await day(10), await day(11)];
    const save = (who: Staff, at: string, body: object = {}) =>
      who.browser.send("PUT /game-sets/[subject]/[day]", { version: 0, size: 5, questionIds: games.slice(0, 5).map(({ id }) => id), ...body }, { parts: { subject, day: at } });
    expect(await refusal(save(tutor, first))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(save(admin, first))).toBe("FORBIDDEN");
    expect(await refusal(editor.browser.send("PUT /game-sets/[subject]/[day]", { version: 0, size: 5, questionIds: [] }, { parts: { subject: "none", day: first } }))).toBe("NOT_FOUND");
    expect(await refusal(save(editor, await day()))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(save(editor, first, { questionIds: [games[0]!.id, games[0]!.id, randomUUID()] }))).toBe("VALIDATION_FAILED, questionIds.1 INVALID_FORMAT, questionIds.2 INVALID_FORMAT");
    expect(gameSetSchema.parse(await (await save(editor, first)).json())).toMatchObject({ version: 1, state: "ready", players: 0 });
    expect(await refusal(save(editor, first))).toBe("CONFLICT");
    expect(await refusal(save(editor, next))).toBe("VALIDATION_FAILED, questionIds.0 ALREADY_USED, questionIds.1 ALREADY_USED, questionIds.2 ALREADY_USED, questionIds.3 ALREADY_USED, questionIds.4 ALREADY_USED");
    expect(gameSetSchema.parse(await (await save(editor, first, { version: 1, size: 6, questionIds: [games[5]!.id] })).json())).toMatchObject({ version: 2, size: 6, state: "short", questions: [{ id: games[5]!.id }] });
    const sets = (from: string, to: string, who = editor) => who.browser.send("GET /game-sets", undefined, { query: `?subject=${subject}&from=${from}&to=${to}` });
    const page = gameSetsResponseSchema.parse(await (await sets(await day(-4), next)).json());
    expect(page.items).toHaveLength(16);
    expect(page.items.map(({ state }) => state)).toContain("fixed");
    expect(page.daysLeft).toBe(1);
    expect(await refusal(sets(next, first))).toBe("VALIDATION_FAILED, to INVALID_FORMAT");
    expect(await refusal(sets(first, next, tutor))).toBe("FORBIDDEN");
    // The jobs fix the set of a day that nobody looked at.
    await pass();
    await (await import("../../src/server/jobs/run")).runJobs();
    expect(gameSetsResponseSchema.parse(await (await sets(await day(), await day())).json())).toMatchObject({ items: [{ state: "fixed", players: 0 }], daysLeft: 0 });
  });
});
