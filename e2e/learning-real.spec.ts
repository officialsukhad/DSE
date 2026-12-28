import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleQuestion } from "../tests/support/learning-examples";
import { button, choose, field, heading } from "./support/identity-pages";
import { islandNotes } from "./support/made-up-pdf";
import { approveCourse, buyCourse, call, draftCourse } from "./support/real-course";
import { asAdministrator, forgetAttempts, hasRealServer, inNewBrowser, newStaff, newStudent } from "./support/real-server";
import { test } from "./support/real-test";

// The whole of S05 to S07 against the real server and database. The video company and the payment company are made up.
const { ADMIN_DATABASE_URL, AUTH_SECRET, LOCAL_FILES_DIR, PAYMENTS_DATABASE_URL } = process.env;
test.skip(!hasRealServer || !ADMIN_DATABASE_URL || !AUTH_SECRET || !LOCAL_FILES_DIR || !PAYMENTS_DATABASE_URL, "needs the local database, its administrator, the payments login and a folder for files");
test.use({ actionTimeout: 15_000 });
test.beforeAll(forgetAttempts);

const w = en.publishing;
const i = en.items;
const film = { name: "island.webm", mimeType: "video/webm", buffer: readFileSync(join(import.meta.dirname, "support/made-up-video.webm")) };
/** One white dot. */
const dot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==", "base64");
const pdf = { name: "island.pdf", mimeType: "application/pdf", buffer: islandNotes };

const named = (page: Page, name: string) => page.locator(`[name="${name}"]`);
const said = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text }).first();
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: /^Saved\.$/ })).toBeVisible();
async function pick(page: Page, name: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name, exact: true }).click();
  await (await chooser).setFiles(file);
}
async function titled(page: Page, name: string, english: string, chinese: string) {
  await named(page, `${name}.en`).fill(english);
  await named(page, `${name}.zh-HK`).fill(chinese);
}
async function newTest(tutor: Page, mark: string, kind: "mock" | "practice" = "mock") {
  const [english, chinese] = kind === "mock" ? [`Test ${mark}`, `測驗${mark}`] : [`Set ${mark}`, `練習${mark}`];
  await tutor.goto("/en/tutor/mock-tests");
  await button(tutor, en.tests.add).click();
  await titled(tutor, "title", english, chinese);
  await choose(tutor, en.tests.kind, en.tests.kinds[kind]);
  await button(tutor, w.create).click();
  await button(tutor, en.tests.addQuestions).click();
  await tutor.getByRole("list", { name: en.tests.fromBank }).getByRole("button", { name: en.tests.addOne }).first().click();
  if (kind === "mock") await named(tutor, "minutes").fill("45");
  await named(tutor, "attempts").fill("2");
  await tutor.keyboard.press("Tab");
  await button(tutor, w.save).click();
  await saved(tutor);
  await finish(tutor);
}
async function newTask(tutor: Page, title: { en: string; "zh-HK": string }, kind: "assignment" | "essay") {
  await tutor.goto("/en/tutor/assignments");
  await button(tutor, en.tasks.add).click();
  await titled(tutor, "title", title.en, title["zh-HK"]);
  await button(tutor, w.create).click();
  await expect(heading(tutor)).toHaveText(title.en);
  await choose(tutor, en.tasks.field.kind, en.myTasks.kind[kind]);
  await named(tutor, "prompt.en").fill("Write about a made-up trip.");
  await named(tutor, "guide.en").fill("Look for three ideas.");
  if (kind === "assignment") await tutor.getByText(en.bank.canAttach).click();
  await tutor.keyboard.press("Tab");
  await button(tutor, w.save).click();
  await saved(tutor);
  await finish(tutor);
}
/** Puts everything named here in the first lesson and sends the course to be approved. */
async function fillLesson(tutor: Page, courseId: string, names: string[]) {
  await tutor.goto(`/en/tutor/course-builder/${courseId}`);
  await tutor.getByRole("tab", { name: en.courseEditor.tabs.outline }).click();
  await tutor.getByRole("button", { name: /^Edit the lessons of Chapter 1/ }).click();
  const lesson = tutor.getByRole("group", { name: `Lesson 1, ${en.courseEditor.field.materials}` });
  for (const name of names) {
    await lesson.getByRole("button", { name: en.materials.add }).click();
    await tutor.getByRole("option", { name }).click();
  }
  await button(tutor, w.save).click();
  await saved(tutor);
  await button(tutor, w.action.submit).click();
  await expect(said(tutor, w.done.submit)).toBeVisible();
}
const draftSaved = (page: Page) =>
  expect(page.locator("p[role=status]", { hasText: /^Saved$/ }).or(page.getByRole("status").getByText(en.work.saved, { exact: true })).first()).toBeVisible();
async function finish(page: Page) {
  await button(page, i.finish.replace("{number}", "1")).click();
  await expect(page.getByText("Version 1 is finished, and nothing has changed since.")).toBeVisible();
}

test("a tutor prepares a course, a Super admin reads it, and a student learns with it in both languages", async ({ page: student, browser, baseURL }) => {
  test.setTimeout(300_000);
  const [tutor, admin, finance] = await Promise.all([1, 2, 3].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page, Page];
  await Promise.all([
    newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle),
    newStaff(admin, "admin", "/en/admin/course-approvals", en.courseEditor.approvalsTitle),
    newStaff(finance, "finance", "/en/finance/refunds", en.staffOrders.refundsTitle),
    newStudent(student),
  ]);
  const course = await draftCourse(tutor);
  const mark = course.slug.slice(-8);

  await test.step("a video", async () => {
    await tutor.goto("/en/tutor/videos");
    await button(tutor, en.videos.add).click();
    await titled(tutor, "title", `Film ${mark}`, `影片${mark}`);
    await pick(tutor, en.videos.chooseFile, film);
    await button(tutor, en.videos.upload).click();
    await expect(heading(tutor)).toHaveText(`Film ${mark}`);
    await expect(button(tutor, en.video.play)).toBeVisible({ timeout: 45_000 });
    await button(tutor, en.videos.addChapter).click();
    await named(tutor, "chapters.0.at").fill("0:00");
    await titled(tutor, "chapters.0.title", "The start", "開始");
    await button(tutor, w.save).click();
    await saved(tutor);
    await button(tutor, en.video.play).click();
    await expect(tutor.locator("video")).toBeVisible();
  });

  await test.step("notes", async () => {
    await tutor.goto("/en/tutor/notes");
    await button(tutor, en.documents.add).click();
    await titled(tutor, "title", `Notes ${mark}`, `筆記${mark}`);
    await button(tutor, w.create).click();
    await pick(tutor, en.documents.choose, pdf);
    await expect(tutor.getByRole("group", { name: "Page 1 of 3" })).toContainText("The made-up island");
    await button(tutor, w.save).click();
    await saved(tutor);
    await finish(tutor);
  });

  await test.step("a test", async () => {
    const parts = exampleQuestion.content.parts.map((part) => ({ ...part, id: randomUUID() }));
    const content = { ...exampleQuestion.content, topic: `Roots ${mark}`, parts };
    const { id, version } = await call<{ id: string; version: number }>(tutor, "POST", "/bank-questions", { content });
    await tutor.goto(`/en/tutor/question-bank/${id}`);
    await expect(tutor.locator(".katex").first()).toBeVisible();
    await button(tutor, i.finish.replace("{number}", "1")).click();
    await expect(said(tutor, en.bank.finished.replace("{number}", "1"))).toBeVisible();
    expect(version).toBe(1);
    await newTest(tutor, mark);
  });

  await test.step("an essay", () => newTask(tutor, { en: `Essay ${mark}`, "zh-HK": `作文${mark}` }, "essay"));

  await test.step("the lesson, and what the approver sees", async () => {
    await fillLesson(tutor, course.id, [`Video: Film ${mark}`, `Notes: Notes ${mark}`, `Test: Test ${mark}`, `Written task: Essay ${mark}`]);

    await admin.goto(`/en/admin/course-approvals/${course.id}`);
    await admin.getByRole("button", { name: "Open: Video" }).click();
    await expect(button(admin, en.video.play)).toBeVisible();
    await admin.getByRole("button", { name: /^Open: Notes/ }).click();
    await expect(admin.getByRole("group", { name: "Page 1 of 3" })).toContainText("The made-up island");
    await admin.getByRole("button", { name: /^Open: Test/ }).click();
    await expect(admin.getByText("One mark for each step.")).toBeVisible();
    await admin.getByRole("button", { name: /^Open: Written task/ }).click();
    await expect(admin.getByText("Look for three ideas.")).toBeVisible();
    await expect(said(admin, "4 of 4 opened")).toBeVisible();
  });
  await approveCourse(admin, course.id);

  await test.step("a stranger to the course gets nothing", async () => {
    await student.goto("/en/student/mock-tests");
    await expect(student.getByText(`Test ${mark}`)).toHaveCount(0);
    await student.goto(`/en/student/my-courses/${course.id}`);
    await expect(heading(student)).toHaveText("This course can't be opened");
  });
  await buyCourse(student, baseURL!, course.slug);

  await test.step("the lesson and its video", async () => {
    await student.goto("/en/student/my-courses");
    await student.getByRole("link", { name: new RegExp(`^${en.study.openCourse}`) }).click();
    await expect(heading(student)).toHaveText(course.title.en);
    await student.getByRole("link", { name: "Factorising" }).first().click();
    await expect(heading(student)).toHaveText("Factorising");
    await button(student, en.video.play).click();
    const video = student.locator("video");
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(2);
    await button(student, en.study.markDone).click();
    await expect(said(student, en.study.markedDone)).toBeVisible();
    await video.evaluate((element: HTMLVideoElement) => element.pause());
    await student.waitForTimeout(500);
    await student.reload();
    await expect(student.getByRole("button", { name: /^Play from 0:0\d$/ })).toBeVisible();
  });

  await test.step("the notes, with a highlight and a card", async () => {
    await student.getByRole("link", { name: `Notes ${mark}` }).click();
    const line = student.locator("[data-page] span").getByText("Every island here is invented.", { exact: true });
    await line.click({ clickCount: 3 });
    await button(student, en.notes.colours.green).click();
    await expect(student.locator("[data-page] > span[data-colour]")).toHaveCount(1);
    await button(student, en.pdf.next).click();
    await expect(student.locator("[data-page]")).toContainText("The second page");
    await student.goto("/en/student/notebook");
    await choose(student, en.notebook.show, en.notebook.kinds.highlight);
    await expect(student.getByText("Every island here is invented.")).toBeVisible();
    await button(student, en.cards.make).click();
    await named(student, "front").fill("Which islands are real?");
    await named(student, "back").fill("None");
    await button(student, en.cards.save).click();
    await student.getByRole("link", { name: en.cards.made }).click();
    await expect(student.getByText("Which islands are real?").first()).toBeVisible();
  });

  await test.step("the test in Chinese, its result and the mistake", async () => {
    await student.goto("/zh-HK/student/mock-tests");
    await student.getByRole("button", { name: new RegExp(`測驗${mark}`) }).click();
    await button(student, zh.startTest.startNow).click();
    await expect(student).toHaveURL(/\/zh-HK\/student\/attempts\/[0-9a-f-]{36}$/);
    await student.getByRole("radio").nth(1).click({ force: true });
    await expect(said(student, zh.exam.saved)).toBeVisible();
    await field(student, zh.paper.answer).first().fill("１３");
    await student.getByRole("textbox").last().fill("我取了平方根。");
    await student.waitForTimeout(1500);
    await expect(said(student, zh.exam.saved)).toBeVisible();
    await button(student, zh.exam.toReview).or(button(student, zh.exam.review)).first().click();
    await button(student, zh.exam.handIn).click();
    await expect(student).toHaveURL(/\/results$/);
    await expect(heading(student)).toHaveText(`測驗${mark}`);
    await expect(student.getByText("4 乘 3 等於 12。")).toBeVisible();
    await student.goto("/zh-HK/student/mistakes");
    await expect(student.getByText(`Roots ${mark}`).first()).toBeVisible();
    await button(student, zh.mistakes.resolve).click();
    await expect(student.getByText(zh.mistakes.nowResolved)).toBeVisible();
  });

  await test.step("the essay, with an empty line between its paragraphs", async () => {
    await student.goto("/en/student/writing");
    await student.getByRole("link", { name: `Essay ${mark}` }).click();
    await expect(student.getByText("Look for three ideas.")).toHaveCount(0);
    await named(student, "text").fill("I went to an island.\n\n\n   \nThen a storm came.\n\n");
    await draftSaved(student);
    await button(student, en.work.handIn).click();
    await button(student, en.work.handInYes).click();
    await expect(student.getByText("Version 1 is handed in.")).toBeVisible();
    await expect(student.getByText("Look for three ideas.")).toBeVisible();
    await choose(student, "Content", "7.5 of 10 marks");
    await button(student, en.work.saveCheck).click();
    await expect(student.getByText(en.work.checkSaved)).toBeVisible();
    await named(student, "text").fill("I went to an island.\n\nThen a loud storm came.");
    await button(student, en.work.handInAgain).click();
    await expect(student.getByText("Version 2 is handed in.")).toBeVisible();
    await student.goto("/en/student");
    await expect(student.getByRole("main")).toContainText(course.title.en);
    await student.goto("/zh-HK/student");
    await expect(student.getByRole("main")).toContainText(course.title["zh-HK"]);
  });

  await test.step("Finance sees the use, and the end of access leaves only the student's words", async () => {
    await student.goto("/en/student/purchases");
    await student.getByRole("link", { name: /DSE-/ }).click();
    await expect(student).toHaveURL(/purchases\/[0-9a-f-]{36}$/);
    const orderId = student.url().split("/").at(-1)!;
    await student.getByText(en.refund.ask, { exact: true }).click();
    await student.getByText(course.title.en).last().click();
    await choose(student, en.refund.reason, en.refund.reasons.notGiven);
    await button(student, en.refund.send).click();
    await expect(student.getByText(en.refund.sent)).toBeVisible();
    const [asked] = await asAdministrator("select id from app.refunds where order_id = $1", orderId);
    await finance.goto(`/en/finance/refunds/${(asked as { id: string }).id}`);
    await expect(finance.getByText("Notes opened: 1. Tests started: 1. Written tasks submitted: 1.")).toBeVisible();

    await asAdministrator("select app.end_access(line_id) from app.course_access where course_id = $1", course.id);
    await student.goto("/en/student/writing");
    await student.getByRole("list", { name: en.myTasks.closedTitle }).getByRole("link", { name: `Essay ${mark}` }).click();
    await expect(student.getByText("Then a loud storm came.").first()).toBeVisible();
    await expect(student.getByText("Write about a made-up trip.")).toHaveCount(0);
    await student.goto("/en/student/mock-tests");
    await expect(button(student, `${en.startTest.start}: Test ${mark}`)).toHaveCount(0);
  });
});

test("two tabs, a corrected answer key, an import and handwriting that only its writer can open", async ({ page: student, browser, baseURL }) => {
  test.setTimeout(240_000);
  const [tutor, admin, stranger] = await Promise.all([1, 2, 3].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page, Page];
  await Promise.all([
    newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle),
    newStaff(admin, "admin", "/en/admin/course-approvals", en.courseEditor.approvalsTitle),
    newStudent(stranger),
    newStudent(student),
  ]);
  const course = await draftCourse(tutor);
  const mark = course.slug.slice(-8);

  await test.step("the example file is imported and taken back", async () => {
    await tutor.goto("/en/tutor/question-imports");
    await tutor.getByText(en.imports.format).click();
    const download = tutor.waitForEvent("download");
    await button(tutor, en.imports.example).click();
    const example = readFileSync(await (await download).path());
    await pick(tutor, en.imports.choose, { name: "example.csv", mimeType: "text/csv", buffer: example });
    await tutor.getByRole("button", { name: /^Import \d+ question/ }).click();
    await expect(tutor.getByRole("status").filter({ hasText: "now in your bank" })).toBeVisible();
    await button(tutor, en.imports.reverse).click();
    await button(tutor, en.imports.reverseYes).click();
    await expect(said(tutor, en.imports.reversed)).toBeVisible();
  });

  let question = "";
  await test.step("a question with a picture and a wrong key", async () => {
    await tutor.goto("/en/tutor/question-bank/new");
    await tutor.getByRole("button", { name: en.courseEditor.field.subject }).click();
    await tutor.getByRole("option", { name: "Mathematics", exact: true }).click();
    await field(tutor, en.bank.field.topic).fill(`Roots ${mark}`);
    await named(tutor, "stem.en").fill("Find \\(\\sqrt{9}\\).");
    await tutor.getByRole("button", { name: `${w.choose} ${en.bank.field.rights}` }).click();
    await tutor.getByRole("option", { name: en.bank.rightsKinds.ownWork }).click();
    await named(tutor, "parts.0.options.0.content.en").fill("9");
    await named(tutor, "parts.0.options.1.content.en").fill("3");
    for (const option of ["Option 4", "Option 3"]) await button(tutor, w.removeNamed.replace("{name}", option)).click();
    await tutor.getByText(en.bank.isRight.replace("{letter}", "A")).click();
    await named(tutor, "parts.0.explanation.en").fill("3 times 3 is 9.");
    await button(tutor, `Add a picture: ${en.bank.field.stem}`).click();
    await pick(tutor, en.bank.choosePicture, { name: "root.png", mimeType: "image/png", buffer: dot });
    await field(tutor, en.bank.pictureWords).fill("Three rows");
    await tutor.keyboard.press("Tab");
    await button(tutor, w.save).click();
    await expect(tutor).toHaveURL(/question-bank\/[0-9a-f-]{36}$/);
    question = tutor.url();
    await expect(tutor.getByRole("img", { name: "Three rows" }).first()).toBeVisible();
    await button(tutor, i.finish.replace("{number}", "1")).click();
    await expect(said(tutor, en.bank.finished.replace("{number}", "1"))).toBeVisible();
  });
  await newTest(tutor, mark);
  await newTest(tutor, mark, "practice");
  await newTask(tutor, { en: `Homework ${mark}`, "zh-HK": `功課${mark}` }, "assignment");
  await fillLesson(tutor, course.id, [`Test: Test ${mark}`, `Test: Set ${mark}`, `Written task: Homework ${mark}`]);
  await approveCourse(admin, course.id);
  await buyCourse(student, baseURL!, course.slug);

  await test.step("two tabs give two answers, and the student chooses", async () => {
    await student.goto("/en/student/mock-tests");
    await student.getByRole("button", { name: new RegExp(`Test ${mark}`) }).click();
    await button(student, en.startTest.startNow).click();
    await expect(student).toHaveURL(/\/attempts\/[0-9a-f-]{36}$/);
    await expect(student.getByRole("img", { name: "Three rows" })).toBeVisible();
    const other = await student.context().newPage();
    await other.goto(student.url());
    await other.getByRole("radio").first().click({ force: true });
    await expect(said(other, en.exam.saved)).toBeVisible();
    await student.getByRole("radio").nth(1).click({ force: true });
    await expect(student.getByRole("alert").filter({ hasText: en.exam.twoAnswers })).toBeVisible();
    await button(student, en.exam.keepMine).click();
    await expect(said(student, en.exam.saved)).toBeVisible();
    await other.close();
    await button(student, en.exam.toReview).or(button(student, en.exam.review)).first().click();
    await button(student, en.exam.handIn).click();
    await expect(student).toHaveURL(/\/results$/);
    await expect(student.getByText("0 of 1 marks", { exact: true }).first()).toBeVisible();
  });

  await test.step("the tutor repairs the key, and the student hears of it", async () => {
    const result = student.url();
    await tutor.goto(question);
    for (const letter of ["A", "B"]) await tutor.getByText(en.bank.isRight.replace("{letter}", letter)).click();
    await button(tutor, w.save).click();
    await expect(said(tutor, w.saved)).toBeVisible();
    await field(tutor, en.bank.reason).fill("The key said 9.");
    await button(tutor, en.bank.correct).click();
    await expect(said(tutor, en.bank.corrected)).toBeVisible();
    await expect(async () => {
      await student.goto(result);
      await expect(student.getByText("1 of 1 marks", { exact: true }).first()).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await student.goto("/zh-HK/student/notifications");
    await expect(student.getByText(zh.notifications.kind.resultCorrected.replace("{title}", `測驗${mark}`))).toBeVisible();
  });

  await test.step("handwriting, which another student cannot open", async () => {
    await student.goto("/en/student/assignments");
    await student.getByRole("link", { name: `Homework ${mark}` }).click();
    await student.locator("input[type=file]").setInputFiles({ name: "page.png", mimeType: "image/png", buffer: dot });
    const file = student.getByRole("link", { name: "Open page.png" });
    await expect(file).toBeVisible();
    await draftSaved(student);
    const address = (await file.getAttribute("href"))!;
    expect((await student.request.get(address)).status()).toBe(200);
    expect((await stranger.request.get(address)).status()).toBe(404);
    expect((await tutor.request.get(address)).status()).toBe(404);
    const other = await student.context().newPage();
    await other.goto(student.url());
    await named(other, "text").fill("From my phone.");
    await draftSaved(other);
    await named(student, "text").fill("From my computer.");
    await expect(student.getByRole("alert").filter({ hasText: en.work.twoDrafts })).toContainText("From my phone.");
    await button(student, en.exam.keepMine).click();
    await draftSaved(student);
    await button(student, en.work.handIn).click();
    await button(student, en.work.handInYes).click();
    await expect(student.getByText("Version 1 is handed in.")).toBeVisible();
    await other.close();
  });

  await test.step("practice and a revision task", async () => {
    await student.goto("/en/student/practice");
    await field(student, en.myTests.howMany).fill("1");
    await button(student, en.myTests.startPractice).click();
    await expect(student.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
    await student.goto("/en/student/mistakes");
    await button(student, en.revision.add).click();
    await named(student, "title").fill("Read chapter 2");
    await button(student, en.revision.save).click();
    await button(student, `${en.revision.markDone}: Read chapter 2`).click();
    await expect(button(student, `${en.revision.markOpen}: Read chapter 2`)).toBeVisible();
  });
});
