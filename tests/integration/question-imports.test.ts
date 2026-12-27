import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { bankQuestionSchema, bankQuestionsResponseSchema, importColumns, questionImportSchema, questionImportsResponseSchema, type QuestionImport } from "../../src/contracts/assessment";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { sendFile } from "./file-records";
import { addTest, saveQuestion, startCourse } from "./learning-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let otherTutor: Staff;
let student: Browser;

beforeAll(async () => {
  server = await startServer();
  tutor = await staffMember(server, "import-tutor@example.invalid", "tutor");
  otherTutor = await staffMember(server, "import-other@example.invalid", "tutor");
  student = await registerFully(server, "import-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const subject = "mathematics";
type Row = Partial<Record<(typeof importColumns)[number], string>>;
const row = (id: string, changes: Row = {}): Row => ({
  external_id: id, domain: `Topic ${id}`, subject, locale: "en", type: "number", prompt: `Question ${id}`, answer_json: '{"value":"12"}', difficulty: "easy",
  source_rights: "ownWork:", status: "ready", ...changes,
});
const csv = (rows: Row[]) => Buffer.from([importColumns.join(), ...rows.map((one) => importColumns.map((name) => `"${(one[name] ?? "").replaceAll('"', '""')}"`).join())].join("\n"));
const send = (rows: Row[] | Buffer, { browser } = tutor) => sendFile(browser, { purpose: "questionImport", name: "bank.csv", bytes: Buffer.isBuffer(rows) ? rows : csv(rows) });
const check = async (rows: Row[] | Buffer, owner = tutor) =>
  read(questionImportSchema, owner.browser, "POST /question-imports", { fileId: (await send(rows, owner)).id });
const sendCommit = ({ id, version, hash }: QuestionImport, browser = tutor.browser, key?: string) =>
  browser.send("POST /question-imports/[id]/commit", { version, hash: hash ?? "0".repeat(64) }, { id, key });
const sendReverse = ({ id, version }: QuestionImport, browser = tutor.browser) => browser.send("POST /question-imports/[id]/reverse", { version }, { id });
const commit = async (checked: QuestionImport) => questionImportSchema.parse(await (await sendCommit(checked)).json());
const get = (id: string) => read(questionImportSchema, tutor.browser, "GET /question-imports/[id]", undefined, { id });
const bank = async (topic: string, more = "") =>
  (await read(bankQuestionsResponseSchema, tutor.browser, "GET /bank-questions", undefined, { query: `?topic=${encodeURIComponent(topic)}${more}` })).items;
const unique = () => randomUUID().slice(0, 8);

it("is checked first, and saves everything at once", async () => {
  const [one, two] = [unique(), unique()];
  const checked = await check([row(one), row(two, { status: "draft" })]);
  expect(checked).toMatchObject({ state: "checked", version: 2, fileName: "bank.csv", counts: { valid: 2, duplicate: 0, warning: 0, rejected: 0 }, canCommit: true, canReverse: false });
  expect(await bank(`Topic ${one}`)).toEqual([]);
  expect(await refusal(sendCommit({ ...checked, hash: "0".repeat(64) }))).toBe("CONFLICT");
  const key = randomUUID();
  const all = await Promise.all([sendCommit(checked, tutor.browser, key), sendCommit(checked, tutor.browser, key), sendCommit(checked)]);
  // Either one of the two that are the same comes first, or the third does.
  const [first, repeat, another] = all.map(({ status }) => status);
  expect(repeat).toBe(first);
  expect([first, another].sort()).toEqual([200, 409]);
  expect(await get(checked.id)).toMatchObject({ state: "committed", canCommit: false, canReverse: true });
  expect(await bank(`Topic ${one}`)).toMatchObject([{ latest: 1, version: 2, hasChanges: false }]);
  expect(await bank(`Topic ${two}`)).toMatchObject([{ latest: null, version: 1, hasChanges: true }]);
  expect(await server.sql("select action, record_number from app.audit_events where record_id = $1", [checked.id])).toEqual([{ action: "question.import", record_number: 2 }]);
});

it("saves nothing when a row is rejected", async () => {
  const good = unique();
  const checked = await check([row(good), row(unique(), { subject: "alchemy" })]);
  expect(checked).toMatchObject({ canCommit: false, counts: { valid: 1, rejected: 1 }, problems: [{ line: 3, column: "subject", problem: "unknownSubject", isWarning: false }] });
  expect(await refusal(sendCommit(checked))).toBe("ACTION_FORBIDDEN");
  expect(await bank(`Topic ${good}`)).toEqual([]);
});

it("changes nothing when the same file comes twice", async () => {
  const rows = [row(unique()), row(unique())];
  // Both were checked before one was saved.
  const [first, second] = [await check(rows), await check(rows)];
  await commit(first);
  expect(await refusal(sendCommit(second))).toBe("CONFLICT");
  expect(await get(second.id)).toMatchObject({ canCommit: false });
  const third = await check(rows);
  expect(third).toMatchObject({ counts: { valid: 0, duplicate: 2, rejected: 0 }, canCommit: false });
  expect(await refusal(sendCommit(third))).toBe("ACTION_FORBIDDEN");
  // Another tutor's bank is another one.
  expect((await check(rows, otherTutor)).counts.valid).toBe(2);
});

it("is reversed, except for what was used or changed since", async () => {
  const ids = [unique(), unique(), unique()];
  const saved = await commit(await check(ids.map((id) => row(id))));
  const [free, changed, used] = await Promise.all(ids.map(async (id) => {
    const [found] = await bank(`Topic ${id}`);
    return read(bankQuestionSchema, tutor.browser, "GET /bank-questions/[id]", undefined, { id: found!.id });
  }));
  await saveQuestion(tutor, changed!, { ...changed!.content, paper: "Paper 1" });
  await addTest(tutor, (await startCourse(tutor, `import-${unique()}`)).id, [used!]);
  const reversed = questionImportSchema.parse(await (await sendReverse(saved)).json());
  expect(reversed).toMatchObject({ state: "reversed", canReverse: false });
  expect(await bank(free!.content.topic, "&archived=true")).toHaveLength(1);
  for (const question of [changed!, used!]) expect(await bank(question.content.topic)).toHaveLength(1);
  expect((await check(ids.map((id) => row(id)))).counts).toMatchObject({ valid: 1, duplicate: 2 });
  expect(await refusal(sendReverse(reversed))).toBe("CONFLICT");
});

it("says when a file cannot be read", async () => {
  for (const bytes of [Buffer.from("a,b\n1,2"), csv([]), csv(Array.from({ length: 501 }, (_, index) => row(`many-${index}`)))]) {
    expect(await check(bytes)).toMatchObject({ state: "unreadable", hash: null, canCommit: false });
  }
});

it("goes on with a check that was cut short", async () => {
  const file = await send([row(unique())]);
  const [made] = await server.sql<{ id: string }>("insert into app.question_imports (owner_id, file_id, file_name) select sender_id, id, name from app.files where id = $1 returning id", [file.id]);
  await server.sql("insert into app.file_uses (file_id, kind, owner_id, number) values ($1, 'import', $2, 1)", [file.id, made!.id]);
  const all = await Promise.all([get(made!.id), get(made!.id)]);
  expect(all[0]).toMatchObject({ state: "checked", version: 2 });
  expect(all[1]).toEqual(all[0]);
});

it("belongs to its tutor", async () => {
  const checked = await check([row(unique())]);
  expect(await refusal(otherTutor.browser.send("GET /question-imports/[id]", undefined, { id: checked.id }))).toBe("NOT_FOUND");
  expect(await refusal(sendCommit(checked, otherTutor.browser))).toBe("NOT_FOUND");
  expect(await refusal(student.send("GET /question-imports"))).toBe("FORBIDDEN");
  expect(await refusal(otherTutor.browser.send("POST /question-imports", { fileId: (await send([row(unique())])).id }))).toBe("NOT_FOUND");
  const page = await read(questionImportsResponseSchema, tutor.browser, "GET /question-imports", undefined, { query: "?limit=1" });
  expect(page.items[0]!.id).toBe(checked.id);
  expect((await read(questionImportsResponseSchema, tutor.browser, "GET /question-imports", undefined, { query: `?limit=1&cursor=${page.nextCursor}` })).items[0]!.id).not.toBe(checked.id);
});

it("saves the largest file within the database's time limit", async () => {
  const mark = unique();
  const pair = (index: number): Row[] => ["en", "zh-HK"].map((locale) => row(`${mark}-${index}-${locale}`, {
    domain: `Large ${mark}`, locale, translation_group: `${index}`, type: "choice", options_json: '["1","2","3","4"]', answer_json: '{"correct":[2]}', prompt: "x".repeat(600), explanation: "y".repeat(300),
  }));
  const checked = await check(Array.from({ length: 250 }, (_, index) => pair(index)).flat());
  expect(checked.counts.valid).toBe(500);
  const started = Date.now();
  expect(await commit(checked)).toMatchObject({ state: "committed" });
  expect(Date.now() - started).toBeLessThan(4000);
  expect((await bank(`Large ${mark}`, "&limit=1")).length).toBe(1);
});
