import { expect, type Page } from "@playwright/test";
import type { Material } from "../src/contracts/materials";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { exampleQuestion, exampleTest } from "../tests/support/learning-examples";
import { button, choose, field, heading } from "./support/identity-pages";
import type { LearningServer } from "./support/learning-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const w = en.publishing;
const b = en.bank;
const p = en.paper;
const i = en.items;
/** Exactly, because "not saved" has the word as well. */
const said = (page: Page, text: string) => page.getByRole("status").filter({ hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });
/** Leaving a field takes its message away, which moves the button below it. */
const leave = (page: Page) => page.keyboard.press("Tab");
const alertWith = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });
const named = (page: Page, name: string) => page.locator(`[name="${name}"]`);

function ownCourse(page: Page, site: LearningServer, content = algebraDraft, change = {}) {
  const viewer = site.identity.readyViewer(page.context())!;
  return site.addCourse(content, { ownerId: viewer.id, ownerName: "Tai Man Chan", ...change });
}
async function pick(page: Page, name: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name, exact: true }).click();
  await (await chooser).setFiles(file);
}
/** One white dot. */
const dot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==", "base64");

test("a tutor writes a question with a formula and a picture, and finishes it", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  await page.goto("/en/tutor/question-bank");
  await expect(page.getByText(b.none)).toBeVisible();
  await page.getByRole("link", { name: b.write }).click();
  await expect(heading(page)).toHaveText(b.newTitle);

  // Nobody guesses the rights or the right answer.
  await choose(page, en.courseEditor.field.subject, "Mathematics");
  await field(page, b.field.topic).fill("Square roots");
  await named(page, "stem.en").fill("Find \\(\\sqrt{9}\\). <b>Take care</b>");
  await button(page, w.save).click();
  const problems = page.getByRole("group", { name: w.checkThese });
  await expect(problems).toContainText(b.field.rights);
  await expect(problems).toContainText(b.chooseRight);
  expect(site.requestsTo("POST /bank-questions")).toHaveLength(0);

  await page.getByRole("button", { name: `${w.choose} ${b.field.rights}` }).click();
  await page.getByRole("option", { name: b.rightsKinds.ownWork }).click();
  await named(page, "parts.0.options.0.content.en").fill("9");
  await named(page, "parts.0.options.1.content.en").fill("3");
  await button(page, w.removeNamed.replace("{name}", "Option 4")).click();
  await button(page, w.removeNamed.replace("{name}", "Option 3")).click();
  await page.getByText(b.isRight.replace("{letter}", "B")).click();

  // The preview draws the formula, and shows HTML as the words that were typed.
  const shown = page.locator("section").filter({ has: page.getByRole("heading", { name: b.previewTitle }) });
  await expect(shown.locator(".katex").first()).toBeVisible();
  await expect(shown).toContainText("<b>Take care</b>");
  await expect(shown.getByRole("radio")).toHaveCount(2);

  await button(page, `Add a picture: ${b.field.stem}`).click();
  await pick(page, b.choosePicture, { name: "root.png", mimeType: "image/png", buffer: dot });
  await expect(field(page, b.pictureWords)).toBeVisible();
  await button(page, w.save).click();
  await expect(problems).toContainText(b.picture);
  await field(page, b.pictureWords).fill("A square with three rows");
  await leave(page);
  await button(page, w.save).click();

  await expect(page).toHaveURL(/\/en\/tutor\/question-bank\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText("Square roots");
  const [saved] = site.questions;
  expect(saved!.item.content.parts[0]!.prompt).toEqual({
    en: [{ kind: "text", text: "Find \\(\\sqrt{9}\\). <b>Take care</b>" }, { kind: "picture", fileId: expect.any(String), alt: "A square with three rows" }],
    "zh-HK": null,
  });
  await expect(page.getByRole("img", { name: "A square with three rows" }).first()).toBeVisible();
  await button(page, i.finish.replace("{number}", "1")).click();
  await expect(said(page, b.finished.replace("{number}", "1"))).toBeVisible();
  await expectAccessible(page);
});

test("a picture stays with its text while the question is saved for the first time, and with its option while options move", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  site.fileCheck = "checking";
  await page.goto("/en/tutor/question-bank/new");
  await choose(page, en.courseEditor.field.subject, "Mathematics");
  await field(page, b.field.topic).fill("Shapes");
  await page.getByRole("button", { name: `${w.choose} ${b.field.rights}` }).click();
  await page.getByRole("option", { name: b.rightsKinds.ownWork }).click();
  await named(page, "stem.en").fill("Which is a square?");
  for (const [index, text] of ["A", "B", "C", "D"].entries()) await named(page, `parts.0.options.${index}.content.en`).fill(text);
  await page.getByText(b.isRight.replace("{letter}", "B")).click();
  await button(page, `Add a picture: ${b.field.stem}`).click();
  await pick(page, b.choosePicture, { name: "stem.png", mimeType: "image/png", buffer: dot });
  await expect(page.getByText(en.files.checking).first()).toBeVisible();
  await button(page, w.save).click();
  await expect(page).toHaveURL(/question-bank\/[0-9a-f-]{36}$/);
  await expect(page.getByText("stem.png").first()).toBeVisible();
  site.fileCheck = "ready";
  await expect(field(page, b.pictureWords)).toBeVisible();
  await field(page, b.pictureWords).fill("Four shapes");

  site.fileCheck = "checking";
  await button(page, "Add a picture: Option 2 (B)").click();
  await pick(page, b.choosePicture, { name: "option.png", mimeType: "image/png", buffer: dot });
  await expect(page.getByText("option.png").first()).toBeVisible();
  await button(page, w.moveUpNamed.replace("{name}", "Option 2")).click();
  site.fileCheck = "ready";
  await expect(field(page, b.pictureWords)).toHaveCount(2);
  await field(page, b.pictureWords).nth(1).fill("A square");
  await leave(page);
  await button(page, w.save).click();
  await expect(said(page, w.saved)).toBeVisible();
  const [part] = site.questions[0]!.item.content.parts;
  expect(part!.prompt.en).toMatchObject([{ kind: "text" }, { kind: "picture", alt: "Four shapes" }]);
  expect(part!.kind === "choice" && part!.options.map(({ content }) => content.en)).toMatchObject([
    [{ kind: "text", text: "B" }, { kind: "picture", alt: "A square" }],
    [{ kind: "text", text: "A" }],
    [{ kind: "text", text: "C" }],
    [{ kind: "text", text: "D" }],
  ]);
});

test("a question with parts is changed, put in order, and says what is still missing", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const question = site.addQuestion(exampleQuestion.content, { latest: null });
  await page.goto(`/en/tutor/question-bank/${question.id}`);
  await expect(page.locator(".katex").first()).toBeVisible();
  await button(page, w.moveUpNamed.replace("{name}", "Part (b)")).click();
  await named(page, "parts.0.answer").fill("twelve");
  await button(page, w.save).click();
  await expect(page.getByRole("group", { name: w.checkThese })).toContainText(b.field.answer);
  await named(page, "parts.0.answer").fill("1,200");
  await named(page, "parts.2.guide.zh-HK").fill("");
  await leave(page);
  await button(page, w.save).click();
  await expect(said(page, w.saved)).toBeVisible();
  const { content } = site.questions[0]!.item;
  expect(content.parts.map(({ kind }) => kind)).toEqual(["number", "choice", "written"]);
  expect(content.parts[0]).toMatchObject({ answer: "1200" });
  await expect(page.getByText(/^Still missing: Part \(c\), Marking scheme, Chinese\.$/)).toBeVisible();
  await expect(button(page, i.finish.replace("{number}", "1"))).toBeDisabled();

  // A newer version from elsewhere never takes what was typed.
  await field(page, b.field.topic).fill("Mine");
  question.version += 1;
  question.content = { ...question.content, topic: "Theirs" };
  await button(page, w.save).click();
  await expect(alertWith(page, w.conflictTitle)).toBeVisible();
  await expect(field(page, b.field.topic)).toHaveValue("Mine");
  await button(page, w.keepMine).click();
  await button(page, w.save).click();
  await expect(said(page, w.saved)).toBeVisible();
  expect(site.questions[0]!.item.content.topic).toBe("Mine");
});

test("a wrong answer key is repaired with a reason and a password", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const question = site.addQuestion(exampleQuestion.content, { isUsed: true, hasChanges: true });
  await page.goto(`/en/tutor/question-bank/${question.id}`);
  await expect(page.getByText(b.isUsed.replace("{number}", "1"))).toBeVisible();
  await button(page, b.correct).click();
  await expect(alertWith(page, en.form.required)).toBeVisible();
  await field(page, b.reason).fill("The key said 9.");
  site.refuseNext(`POST /bank-questions/${question.id}/actions`, "ACTION_FORBIDDEN");
  await button(page, b.correct).click();
  await expect(alertWith(page, b.correctRefused)).toBeVisible();
  site.refuseNext(`POST /bank-questions/${question.id}/actions`, "PASSWORD_REQUIRED");
  await button(page, b.correct).click();
  await expect(page.getByText(en.error.passwordRequired.title)).toBeVisible();
  await button(page, en.action.back).click();
  await expect(field(page, b.reason)).toHaveValue("The key said 9.");
  await button(page, b.correct).click();
  await expect(said(page, b.corrected)).toBeVisible();
  expect(site.requestsTo(`POST /bank-questions/${question.id}/actions`).at(-1)!.body).toEqual({ action: "correct", version: 1, reason: "The key said 9." });
});

test("a file of questions is checked, corrected, imported and taken back", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const m = en.imports;
  await page.goto("/en/tutor/question-bank");
  await page.getByRole("link", { name: b.toImports }).click();
  await page.getByText(m.format).click();
  const download = page.waitForEvent("download");
  await button(page, m.example).click();
  expect((await download).suggestedFilename()).toBe("questions-example.csv");

  site.importResult = {
    counts: { valid: 2, duplicate: 0, warning: 1, rejected: 1 },
    problems: [
      { line: 3, column: "answer_json", problem: "badAnswer", isWarning: false },
      { line: 4, column: "prompt", problem: "looksLikeFormula", isWarning: true },
    ],
  };
  const file = { name: "island.csv", mimeType: "text/csv", buffer: Buffer.from("made up") };
  await pick(page, m.choose, file);
  await expect(page.getByText(m.stillChecking)).toBeVisible();
  await expect(page.getByText(m.fixFirst)).toBeVisible();
  await expect(page.getByRole("row", { name: /3 answer_json/ })).toContainText(m.problem.badAnswer);
  await expect(page.getByRole("button", { name: /^Import / })).toHaveCount(0);
  await expectAccessible(page);

  site.importResult = { counts: { valid: 3, duplicate: 1, warning: 0, rejected: 0 }, canCommit: true };
  await page.goto("/en/tutor/question-imports");
  await pick(page, m.choose, file);
  await button(page, "Import 3 questions").click();
  await expect(said(page, "3 questions are now in your bank.")).toBeVisible();
  await button(page, m.reverse).click();
  await button(page, m.reverseYes).click();
  await expect(said(page, m.reversed)).toBeVisible();
  await page.goto("/en/tutor/question-imports");
  await expect(page.getByText(m.state.reversed)).toBeVisible();
});

test("a test is put together with buttons, and the approver sees every answer", async ({ page, site, signedInAs }) => {
  signedInAs("tutor", "admin");
  const s = en.tests;
  const roots = site.addQuestion(exampleQuestion.content);
  const lines = site.addQuestion({ ...exampleQuestion.content, topic: "Lines", stem: { en: [{ kind: "text", text: "Look at the line." }], "zh-HK": null } });
  site.addQuestion({ ...exampleQuestion.content, topic: "Unfinished" }, { latest: null });
  ownCourse(page, site);
  await page.goto("/en/tutor/mock-tests");
  await button(page, s.add).click();
  await named(page, "title.en").fill("First test");
  await named(page, "title.zh-HK").fill("第一次測驗");
  await choose(page, s.kind, s.kinds.mock);
  await button(page, w.create).click();
  await expect(heading(page)).toHaveText("First test");
  await expect(page.getByText(s.needsQuestion)).toBeVisible();

  await button(page, s.addQuestions).click();
  const list = page.getByRole("list", { name: s.fromBank });
  await expect(list.getByText(i.notFinished)).toBeVisible();
  await list.getByRole("button", { name: s.addOne }).first().click();
  await field(page, b.search).fill("x^2");
  await page.keyboard.press("Enter");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: s.addOne }).click();
  await button(page, w.moveUpNamed.replace("{name}", "Question 2")).click();
  await named(page, "minutes").fill("2");
  await button(page, w.save).click();
  await expect(page.getByRole("group", { name: w.checkThese })).toContainText("5");
  await named(page, "minutes").fill("45");
  await leave(page);
  await button(page, w.save).click();
  await expect(said(page, w.saved)).toBeVisible();
  const { item } = site.tests[0]!;
  expect(item.content).toMatchObject({ kind: "mock", minutes: 45, attempts: null, writtenMarkedBy: "self" });
  expect(item.content.questions).toEqual([{ id: roots.id, number: 1 }, { id: lines.id, number: 1 }]);
  await expectAccessible(page);

  // A newer version of a question is offered, and never taken by itself.
  site.questions.find((question) => question.item.id === roots.id)!.finished.push(roots.content);
  roots.latest = 2;
  await page.reload();
  await button(page, "Use version 2: Question 1").click();
  await button(page, w.save).click();
  await expect(said(page, w.saved)).toBeVisible();
  await button(page, i.finish.replace("{number}", "1")).click();
  await expect(said(page, i.finished.replace("{number}", "1"))).toBeVisible();

  const material: Material = { kind: "test", id: item.id, number: 1 };
  const modules = algebraDraft.modules.map((module, index) => ({ ...module, lessons: module.lessons.map((lesson, place) => (index === 0 && place === 0 ? { ...lesson, materials: [material] } : lesson)) }));
  const waiting = ownCourse(page, site, { ...algebraDraft, modules }, { state: "inReview" });
  await page.goto(`/en/admin/course-approvals/${waiting.id}`);
  await page.getByRole("button", { name: /^Open: Test/ }).click();
  await expect(page.getByText(p.guide).first()).toBeVisible();
  await expect(page.getByText(en.tests.markedBy.self)).toBeVisible();
  await expect(page.getByRole("heading", { name: en.tests.field.instructions })).toBeVisible();
  await expect(page.getByText(p.rightAnswer).first()).toBeVisible();
});

test("the bank and a test work in Chinese on a phone", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  signedInAs("tutor");
  const question = site.addQuestion(exampleQuestion.content);
  const course = ownCourse(page, site);
  const made = site.addTest(course.id, { ...exampleTest.content, questions: [{ id: question.id, number: 1 }] });
  for (const path of ["question-bank", `question-bank/${question.id}`, "question-imports", "mock-tests", `mock-tests/${made.id}`]) {
    await page.goto(`/zh-HK/tutor/${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(zh.a11y.loadingContent)).toHaveCount(0);
    await expectFits(page);
    await expectAccessible(page);
  }
});
