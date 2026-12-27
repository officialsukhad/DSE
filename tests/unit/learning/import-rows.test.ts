import { describe, expect, it } from "vitest";
import { importColumns, questionContentSchema } from "../../../src/contracts/assessment";
import { readCsv } from "../../../src/server/learning/csv";
import { checkRows, readRows } from "../../../src/server/learning/import-rows";

const bytes = (text: string) => new TextEncoder().encode(text);
const cells = (text: string) => readCsv(bytes(text))?.map((row) => row.cells);

describe("a CSV", () => {
  it("is read with quotes, commas and lines inside cells", () => {
    expect(readCsv(bytes('\uFEFFa,"b ""c"", d"\r\n"1\n2",\r\n\r\n,x'))).toEqual([
      { line: 1, cells: ["a", 'b "c", d'] }, { line: 2, cells: ["1\n2", ""] }, { line: 5, cells: ["", "x"] },
    ]);
    expect(cells("a,b\n")).toEqual([["a", "b"]]);
    expect(cells("a,")).toEqual([["a", ""]]);
    expect(cells("")).toEqual([]);
  });

  it("is refused when it is broken or not in UTF-8", () => {
    for (const text of ['a,"b', 'a"b,c', '"a"b,c', "a\0"]) expect(readCsv(bytes(text)), text).toBeNull();
    expect(readCsv(new Uint8Array([0xa4, 0xa4, 0x2c]))).toBeNull();
  });

  it("is read in one pass, however large it is", () => {
    const started = Date.now();
    expect(readCsv(bytes(`${'"'.repeat(1_000_000)}`))).toHaveLength(1);
    expect(readCsv(bytes(",".repeat(1_000_000)))![0]!.cells).toHaveLength(1_000_001);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

const picture = "3f0f8f0e-4a9f-4b8e-9d57-1c2d3e4f5a6b";
const row = (changes: Partial<Record<(typeof importColumns)[number], string>> = {}) => ({
  external_id: "q-1", domain: "Algebra", subject: "mathematics", locale: "en", translation_group: "", type: "choice", prompt: "Which is 3?",
  options_json: '["2","3"]', answer_json: '{"correct":[2]}', explanation: "", difficulty: "easy", source_rights: "ownWork:", status: "ready", ...changes,
});
const file = (...rows: ReturnType<typeof row>[]) =>
  bytes([importColumns.join(), ...rows.map((one) => importColumns.map((name) => `"${one[name].replaceAll('"', '""')}"`).join())].join("\r\n"));
const check = (...rows: ReturnType<typeof row>[]) => checkRows(readRows(file(...rows))!, { subjects: new Set(["mathematics"]), externalIds: new Set(["old"]), pictures: new Set([picture]) });
const problems = (...rows: ReturnType<typeof row>[]) => check(...rows).problems.map(({ line, column, problem }) => `${line} ${column} ${problem}`);

describe("the rows of an import", () => {
  it("need the agreed columns, and between 1 and 500 of them", () => {
    expect(readRows(bytes("a,b\n1,2"))).toBeNull();
    expect(readRows(file())).toBeNull();
    expect(readRows(file(...Array.from({ length: 500 }, () => row())))).toHaveLength(500);
    expect(readRows(file(...Array.from({ length: 501 }, () => row())))).toBeNull();
  });

  it("become questions that the bank takes", () => {
    const { questions, counts } = check(
      row(),
      row({ external_id: "q-2", type: "number", options_json: "", answer_json: '{"value":"12","tolerance":"0.5","unit":"cm","marks":2}', source_rights: "licensed: A made-up publisher" }),
      row({ external_id: "q-3", type: "written", options_json: "", answer_json: '{"guide":"One mark each"}', status: "draft", explanation: "Because" }),
    );
    expect(counts).toEqual({ valid: 3, duplicate: 0, warning: 0, rejected: 0 });
    for (const { content } of questions) questionContentSchema.parse(content);
    expect(questions.map(({ isReady }) => isReady)).toEqual([true, true, false]);
    const [choice, number, written] = questions.map(({ content }) => content.parts[0]!);
    expect(choice).toMatchObject({ kind: "choice", marks: 1, correctIds: [(choice as { options: { id: string }[] }).options[1]!.id] });
    expect(number).toMatchObject({ answer: "12", tolerance: "0.5", unit: "cm", marks: 2 });
    expect(questions[1]!.content.rights).toEqual({ kind: "licensed", note: "A made-up publisher" });
    expect(written).toMatchObject({ guide: { en: [{ kind: "text", text: "One mark each" }], "zh-HK": null }, explanation: { en: [{ kind: "text", text: "Because" }], "zh-HK": null } });
  });

  it("join in pairs that differ only in their words", () => {
    const chinese = row({ external_id: "q-1-zh", locale: "zh-HK", translation_group: "g", prompt: "哪個是 3？" });
    const { questions, counts } = check(row({ translation_group: "g" }), chinese);
    expect(counts.valid).toBe(2);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({ externalIds: ["q-1", "q-1-zh"], content: { parts: [{ prompt: { en: [{ text: "Which is 3?" }], "zh-HK": [{ text: "哪個是 3？" }] } }] } });
    for (const changes of [{ answer_json: '{"correct":[1]}' }, { options_json: '["2","3","4"]' }, { locale: "en" }, { domain: "代數" }, { status: "draft" }, { explanation: "只有中文" }, { difficulty: "hard" }]) {
      expect(problems(row({ translation_group: "g" }), { ...chinese, ...changes })).toEqual(["2 translation_group pairMismatch", "3 translation_group pairMismatch"]);
    }
    expect(problems(row({ translation_group: "g" }), chinese, row({ external_id: "q-3", translation_group: "g" }))).toHaveLength(3);
    // One half was saved before, so the other cannot become a question by itself.
    expect(problems(row({ external_id: "old", translation_group: "g" }), chinese)).toEqual(["2 external_id alreadyImported", "3 translation_group pairMismatch"]);
  });

  it("are refused with the column and the reason", () => {
    const refused: [Partial<ReturnType<typeof row>>, string][] = [
      [{ external_id: "" }, "external_id missingValue"], [{ prompt: "  " }, "prompt missingValue"], [{ options_json: "" }, "options_json missingValue"],
      [{ locale: "zh" }, "locale badValue"], [{ status: "done" }, "status badValue"], [{ type: "essay" }, "type badValue"], [{ prompt: "x".repeat(5001) }, "prompt badValue"],
      [{ options_json: '["1"]' }, "options_json badValue"], [{ options_json: "[1,2" }, "options_json badJson"], [{ answer_json: "{" }, "answer_json badJson"],
      [{ answer_json: '{"correct":[3]}' }, "answer_json badAnswer"], [{ answer_json: '{"correct":[1,1]}' }, "answer_json badAnswer"], [{ answer_json: '{"correct":[]}' }, "answer_json badAnswer"],
      [{ type: "number", answer_json: '{"value":"12","tolerance":"-1"}' }, "answer_json badAnswer"], [{ type: "number", answer_json: '{"value":"twelve"}' }, "answer_json badAnswer"],
      [{ type: "written", answer_json: '{"guide":" "}' }, "answer_json badAnswer"], [{ answer_json: '{"correct":[1],"marks":0}' }, "answer_json badAnswer"],
      [{ subject: "alchemy" }, "subject unknownSubject"], [{ source_rights: "" }, "source_rights noRights"], [{ source_rights: "licensed:" }, "source_rights noRights"], [{ source_rights: "mine: yes" }, "source_rights noRights"],
    ];
    for (const [changes, problem] of refused) expect(problems(row(changes)), problem).toEqual([`2 ${problem}`]);
    expect(problems(row(), row())).toEqual(["3 external_id repeatedInFile"]);
    expect(checkRows(readRows(bytes(`${importColumns.join()}\n1,2`))!, { subjects: new Set(), externalIds: new Set(), pictures: new Set() }).problems).toEqual([{ line: 2, column: null, problem: "badValue", isWarning: false }]);
  });

  it("stay text, with a warning, when a spreadsheet would run them", () => {
    const { questions, problems: found, counts } = check(row({ prompt: '=HYPERLINK("http://made.up")' }), row({ external_id: "old" }));
    expect(found).toEqual([{ line: 2, column: "prompt", problem: "looksLikeFormula", isWarning: true }, { line: 3, column: "external_id", problem: "alreadyImported", isWarning: true }]);
    expect(counts).toEqual({ valid: 1, duplicate: 1, warning: 1, rejected: 0 });
    expect(questions[0]!.content.parts[0]!.prompt.en).toEqual([{ kind: "text", text: '=HYPERLINK("http://made.up")' }]);
  });
});

describe("the two columns of the daily game", () => {
  const more = (...rows: readonly (readonly [ReturnType<typeof row>, string, string])[]) =>
    checkRows(
      readRows(bytes([[...importColumns, "media_id", "schedule_date"].join(), ...rows.map(([one, media, day]) => [...importColumns.map((name) => `"${one[name].replaceAll('"', '""')}"`), `"${media}"`, day].join())].join("\n")))!,
      { subjects: new Set(["mathematics"]), externalIds: new Set(), pictures: new Set([picture]) },
    );

  it("may be missing, also one of them", () => {
    expect(readRows(bytes([[...importColumns, "schedule_date"].join(), [...importColumns.map(() => "x"), "2027-01-05"].join()].join("\n")))![0]!.cells).toMatchObject({ media_id: "", schedule_date: "2027-01-05" });
    expect(readRows(bytes([[...importColumns, "other"].join(), "x"].join("\n")))).toBeNull();
    expect(readRows(bytes([[...importColumns, "schedule_date", "media_id"].join(), "x"].join("\n")))).toBeNull();
  });

  it("add a picture with its description, and a day", () => {
    const zh = row({ external_id: "q-2", locale: "zh-HK", translation_group: "g" });
    const { questions, problems: found } = more([row({ translation_group: "g" }), `${picture}: A made-up graph`, "2027-01-05"], [zh, `${picture.toUpperCase()}: 虛構圖表`, "2027-01-05"]);
    expect(found).toEqual([]);
    expect(questions).toMatchObject([{ plannedFor: "2027-01-05", content: { stem: { en: [{ kind: "picture", fileId: picture, alt: "A made-up graph" }], "zh-HK": [{ fileId: picture, alt: "虛構圖表" }] } } }]);
    questionContentSchema.parse(questions[0]!.content);
    expect(more([row({ translation_group: "g" }), "", "2027-01-05"], [zh, "", "2027-01-06"]).counts.rejected).toBe(2);
  });

  it("are refused without a description, with an unknown picture, or with a day that is none", () => {
    for (const [media, day] of [[picture, ""], [`${picture.replace("3", "4")}: A graph`, ""], ["", "2027-02-30"], ["", "tomorrow"]] as const) {
      expect(more([row(), media, day]).problems, `${media} ${day}`).toEqual([{ line: 2, column: media ? "media_id" : "schedule_date", problem: "badValue", isWarning: false }]);
    }
  });
});
