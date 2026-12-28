import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { learningIds } from "../tests/support/learning-examples";
import { button, choose, field, heading } from "./support/identity-pages";
import type { LearningServer } from "./support/learning-server";
import { expectAccessible, expectAsksBeforeClosing, expectFits, test } from "./support/site-test";

const x = en.exam;
const r = en.results;
const s = en.startTest;
const { numberPart } = learningIds;
const drawing = "00000000-0000-4000-8000-000000000992";
const answers = (site: LearningServer, partId: string) => site.requestsTo(`PUT /attempts/${site.attempts[0]!.attempt.id}/answers/${partId}`);
const submits = (site: LearningServer) => site.requestsTo(`POST /attempts/${site.attempts[0]!.attempt.id}/submit`);
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: x.saved })).toBeVisible();
const place = (page: Page, number: number) => page.getByRole("navigation", { name: x.questions }).getByRole("button", { name: `Question ${number},` });
const oneQuestion = (page: Page, number: number) => page.getByRole("heading", { name: `Question ${number} of 2` });

async function start(page: Page, title: string) {
  await page.goto(title === "Example mock test" ? "/en/student/mock-tests" : "/en/student/practice");
  await button(page, `${s.start}: ${title}`).click();
  if (title === "Example mock test") await button(page, s.startNow).click();
  await expect(page).toHaveURL(/\/en\/student\/attempts\/[0-9a-f-]{36}$/);
  await expect(oneQuestion(page, 1)).toBeVisible();
}
const practice = "Example practice";

test("a mock test from its rules to the result, with a self-marked answer", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/mock-tests");
  await expect(page.getByText(en.myTests.noEarlier)).toBeVisible();
  await button(page, `${s.start}: Example mock test`).click();
  await expect(page.getByText("You have 40 minutes.")).toBeVisible();
  await choose(page, s.extra, "25% more time");
  await expect(page.getByText("You have 50 minutes.")).toBeVisible();
  await expectAccessible(page);
  expect(site.attempts).toHaveLength(0);
  await button(page, s.startNow).click();

  await expect(oneQuestion(page, 1)).toBeVisible();
  await expect(page.getByRole("timer")).toContainText(/(50:00|49:5\d)/);
  await expect(page.getByRole("navigation", { name: "Student menu" })).toHaveCount(0);
  await expect(page.locator(".katex").first()).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("radio").nth(1).click({ force: true });
  await saved(page);
  await field(page, en.paper.answer).first().fill("13");
  await button(page, `${x.flag}: Part (b)`).click();
  await saved(page);
  await expect(place(page, 1)).toHaveAccessibleName("Question 1, partly answered, flagged");
  await button(page, x.next).click();
  await expect(oneQuestion(page, 2)).toBeFocused();
  await button(page, x.toReview).click();

  await expect(page.getByRole("heading", { name: x.reviewTitle })).toBeFocused();
  await expect(page.getByText("2 of 2 questions have something empty.")).toBeVisible();
  await expect(page.getByRole("list", { name: x.flaggedOnes }).getByRole("button")).toHaveText(["Question 1"]);
  await expectAccessible(page);
  await page.getByRole("list", { name: x.emptyOnes }).getByRole("button", { name: "Question 1" }).click();
  await page.getByRole("textbox").last().fill("I took the square root.");
  await saved(page);
  await button(page, x.review).click();
  await button(page, x.handIn).click();

  await expect(page).toHaveURL(/\/results$/);
  await expect(heading(page)).toHaveText("Example mock test");
  await expect(page.getByText("1 of 2 marks", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("You chose 25% more time.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Student menu" })).toBeVisible();
  expect(submits(site)).toHaveLength(1);

  await choose(page, r.giveMarks, "1.5 of 2 marks");
  await expect(page.getByText(r.selfMarkSaved)).toBeVisible();
  await expect(page.getByText("You gave yourself 1.5 of 5 marks for written answers.")).toBeVisible();
  await button(page, r.showWork).click();
  await expect(page.getByRole("heading", { name: "Question 2" })).toBeVisible();
  await expectAccessible(page);

  // The address of the test now leads to its result.
  await page.goto(page.url().replace("/results", ""));
  await expect(page).toHaveURL(/\/results$/);
});

test("an answer is kept through a lost connection, and the test is handed in only after it is saved", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await start(page, practice);
  await expect(page.getByRole("timer")).toHaveCount(0);
  // The stand-in answers before the network does, so taking the network away would change nothing.
  await page.route("**/api/v1/attempts/**", (route) => route.abort());
  await field(page, en.paper.answer).first().fill("12");
  await expect(page.getByRole("status").filter({ hasText: x.cutOff })).toBeVisible();
  await expect(page.getByText(x.saved)).toHaveCount(0);
  await button(page, x.review).click();
  await button(page, x.handIn).click();
  await expect(page.getByText(x.waitingForNet)).toBeVisible();
  expect(submits(site)).toHaveLength(0);
  await page.unroute("**/api/v1/attempts/**");
  // On a slow computer several tries have failed by now, and the next one is up to 15 seconds away.
  await expect(page).toHaveURL(/\/results$/, { timeout: 20_000 });
  expect(site.attempts[0]!.result!.marks).toBe(1);
  // Nothing of the student is written to the computer.
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("a lost reply is no conflict, and another tab's answer is", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await start(page, practice);
  site.loseNext(`PUT /attempts/${site.attempts[0]!.attempt.id}/answers/${numberPart}`);
  await field(page, en.paper.answer).first().fill("12");
  await expect.poll(() => answers(site, numberPart).length, { timeout: 10_000 }).toBe(2);
  await saved(page);

  site.answerElsewhere(numberPart, { kind: "number", typed: "9" });
  await field(page, en.paper.answer).first().fill("11");
  const both = page.getByRole("alert").filter({ hasText: x.twoAnswers });
  await expect(both).toContainText("11");
  await expect(both).toContainText("9");
  await expectAccessible(page);
  await button(page, x.review).click();
  await expect(button(page, x.handIn)).toBeDisabled();
  await page.getByRole("list", { name: x.stuckOnes }).getByRole("button").click();
  await button(page, x.keepMine).click();
  await saved(page);
  expect(site.attempts[0]!.attempt.questions[0]!.parts[1]!.answer).toEqual({ kind: "number", typed: "11" });
});

const photo = { name: "drawing.png", mimeType: "image/png", buffer: Buffer.from("made-up picture") };
/** The second question, with a photo that the server is still looking at. */
async function sendPhoto(page: Page, site: LearningServer) {
  site.fileCheck = "checking";
  await start(page, practice);
  await button(page, x.next).click();
  await page.locator("input[type=file]").setInputFiles(photo);
  await expect(page.getByText(en.files.checking).first()).toBeVisible();
}
const filesOf = (site: LearningServer) => {
  const { answer } = site.attempts[0]!.attempt.questions[1]!.parts[0]!;
  return answer?.kind === "written" ? answer.fileIds : [];
};

test("a file that finishes while another question is open is in the answer", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await sendPhoto(page, site);
  await button(page, x.previous).click();
  await expect(oneQuestion(page, 1)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: x.fileOnItsWay })).toBeVisible();
  site.fileCheck = "ready";
  await expect.poll(() => filesOf(site)).toHaveLength(1);
  await saved(page);
  await expect(place(page, 2)).toHaveAccessibleName("Question 2, answered");
});

test("the test is handed in only once a file has arrived", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await sendPhoto(page, site);
  await button(page, x.toReview).click();
  await expect(page.getByRole("list", { name: x.fileOnes }).getByRole("button")).toHaveText(["Question 2"]);
  await expect(page.getByText(x.saved)).toHaveCount(0);
  await expectAccessible(page);
  await button(page, x.handIn).click();
  await expect(page.getByText(x.fileFirst)).toBeVisible();
  expect(submits(site)).toHaveLength(0);
  site.fileCheck = "ready";
  await expect(page).toHaveURL(/\/results$/);
  expect(filesOf(site)).toHaveLength(1);
});

test("a file that is refused while the test is handed in is asked about", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await sendPhoto(page, site);
  await button(page, x.toReview).click();
  await button(page, x.handIn).click();
  await expect(page.getByText(x.fileFirst)).toBeVisible();
  site.fileCheck = "unsafe";
  await expect(page.getByText(x.fileLeft)).toBeVisible();
  await expectAccessible(page);
  expect(submits(site)).toHaveLength(0);
  await button(page, x.goBack).click();
  await expect(oneQuestion(page, 2)).toBeVisible();
  await expect(page.getByText(en.files.refused.unsafe)).toBeVisible();
  await button(page, x.toReview).click();
  await button(page, x.handIn).click();
  await expect(page).toHaveURL(/\/results$/);
});

test("the result says which answers came too late", async ({ page, site, signedInAs }) => {
  test.setTimeout(60_000);
  signedInAs("student");
  site.lengthSeconds = 4;
  await start(page, "Example mock test");
  await page.route("**/api/v1/attempts/**", (route) => route.abort());
  await field(page, en.paper.answer).first().fill("12");
  await expect(page.getByRole("heading", { name: x.timeUp })).toBeVisible();
  // The server takes answers for 10 more seconds.
  await expect.poll(() => Date.now() - Date.parse(site.attempts[0]!.attempt.endsAt!), { timeout: 20_000 }).toBeGreaterThan(10_500);
  await page.unroute("**/api/v1/attempts/**");
  await expect(page).toHaveURL(/\/results$/, { timeout: 20_000 });
  await expect(page.getByText("1 answer did not arrive before the end")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(page.getByText("有 1 個答案未能在結束前送達")).toBeVisible();
});

test("closing the tab asks while an answer needs the student", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await start(page, practice);
  await field(page, en.paper.answer).first().click();
  await field(page, en.paper.answer).first().fill("twelve");
  await expect(page.getByRole("alert").filter({ hasText: x.notANumber })).toBeVisible();
  await expectAsksBeforeClosing(page);
  site.answerElsewhere(numberPart, { kind: "number", typed: "9" });
  await field(page, en.paper.answer).first().fill("11");
  await expect(page.getByRole("alert").filter({ hasText: x.twoAnswers })).toBeVisible();
  await expectAsksBeforeClosing(page);
});

test("a number that cannot be read is not called saved", async ({ page, signedInAs }) => {
  signedInAs("student");
  await start(page, practice);
  await field(page, en.paper.answer).first().fill("twelve");
  await expect(page.getByRole("alert").filter({ hasText: x.notANumber })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "1 answer needs your attention" })).toBeVisible();
  await field(page, en.paper.answer).first().fill("12");
  await saved(page);
});

test("the test ends by the server's clock, and hands itself in", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.clockAhead = 3 * 3_600_000;
  site.lengthSeconds = 9;
  await start(page, "Example mock test");
  await expect(page.getByRole("timer")).toContainText(/0:0[1-9]/);
  await field(page, en.paper.answer).first().fill("12");
  await expect(page).toHaveURL(/\/results$/, { timeout: 20_000 });
  await expect(page.getByText(r.endedByTime)).toBeVisible();
  await expect(page.getByText("1 of 2 marks", { exact: true }).first()).toBeVisible();
});

test("typed answers stay when the language changes and when the session ends", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await start(page, practice);
  await button(page, x.next).click();
  const release = site.hold(`/attempts/${site.attempts[0]!.attempt.id}/answers/${drawing}`);
  await page.getByRole("textbox").fill("A square with four sides");
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(page.getByRole("heading", { name: "第 2 題，共 2 題" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveValue("A square with four sides");
  await expect(page.getByText(zh.exam.only.en)).toBeVisible();
  release();
  await expect(page.getByRole("status").filter({ hasText: zh.exam.saved })).toBeVisible();
  await expectAccessible(page);

  site.identity.endSession(page.context());
  await page.getByRole("textbox").fill("A square with four equal sides");
  await expect(page.getByRole("dialog", { name: zh.error.unauthenticated.title })).toBeVisible();
  await expect(page.getByText("A square with four equal sides")).toBeAttached();
});

test("extra time is said to the second, and too many topics are not cut in silence", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  const mock = site.studentTests.findIndex(({ title }) => title === "Example mock test");
  site.studentTests[mock] = { ...site.studentTests[mock]!, minutes: 45 };
  await page.goto("/en/student/mock-tests");
  await page.getByRole("button", { name: `${s.start}: Example mock test` }).click();
  await choose(page, s.extra, "25% more time");
  await expect(page.getByText("You have 56 minutes and 15 seconds.")).toBeVisible();
  await page.getByRole("link", { name: "繁體中文" }).click();
  await page.getByRole("button", { name: `${zh.startTest.start}: Example mock test` }).click();
  await choose(page, zh.startTest.extra, "增加 25% 時間");
  await expect(page.getByText("你有 56 分鐘 15 秒。")).toBeVisible();

  site.practiceTopics = Array.from({ length: 21 }, (_, index) => ({ subject: "mathematics", subjectName: "Mathematics", topic: `Topic ${index + 1}`, questions: 1 }));
  await page.goto("/en/student/practice");
  for (const { topic } of site.practiceTopics) await page.getByText(`${topic} (1)`, { exact: true }).click();
  await expect(page.getByText("You chose 21 topics, and 20 is the most at once.")).toBeVisible();
  await button(page, en.myTests.startPractice).click();
  expect(site.requestsTo("POST /attempts")).toHaveLength(0);
  await page.getByText("Topic 21 (1)").click();
  await expect(page.getByText("You chose 21 topics")).toHaveCount(0);
  await button(page, en.myTests.startPractice).click();
  await expect.poll(() => (site.requestsTo("POST /attempts")[0]?.body as { topics: string[] } | undefined)?.topics).toHaveLength(20);
});

test("practice by topic, with a wrong number of questions first", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/practice");
  await field(page, en.myTests.howMany).fill("0");
  await button(page, en.myTests.startPractice).click();
  await expect(page.getByRole("alert").filter({ hasText: "50" })).toBeVisible();
  await field(page, en.myTests.howMany).fill("1");
  await page.getByText("Lines (2)").click();
  await expectAccessible(page);
  site.refuseNext("POST /attempts", "NOT_FOUND");
  await button(page, en.myTests.startPractice).click();
  await expect(page.getByText(en.myTests.nothingFits)).toBeVisible();
  await button(page, en.myTests.startPractice).click();
  await expect(page.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
  expect(site.requestsTo("POST /attempts").at(-1)!.body).toEqual({ from: "practice", subject: "mathematics", topics: ["Lines"], difficulty: null, count: 1 });
});

test("a test that is open elsewhere opens, one without attempts says so, and ended access leaves the marks", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await start(page, practice);
  const { id } = site.attempts[0]!.attempt;
  const [set] = site.studentTests;
  set!.openAttemptId = null;
  await page.goto("/en/student/practice");
  await expect(button(page, `${s.start}: ${practice}`)).toBeVisible();
  set!.openAttemptId = id;
  await button(page, `${s.start}: ${practice}`).click();
  await expect(page).toHaveURL(new RegExp(id));

  site.refuseNext("POST /attempts", "ACTION_FORBIDDEN");
  await page.goto("/en/student/mock-tests");
  await button(page, `${s.start}: Example mock test`).click();
  await button(page, s.startNow).click();
  await expect(page.getByText(s.noneLeft)).toBeVisible();

  site.hasAccess = false;
  await page.goto("/en/student/mock-tests");
  await expect(page.getByText(en.myTests.closed)).toBeVisible();
  await expect(page.getByText(en.myTests.none)).toBeVisible();
  await page.goto(`/en/student/attempts/${id}`);
  await expect(page.getByText(x.goneHelp)).toBeVisible();
  await page.goto(`/en/student/attempts/${id}/results`);
  await expect(page.getByText(r.goneHelp)).toBeVisible();
});

test("the exam works with the keyboard, on a phone and in Chinese", async ({ page, signedInAs }) => {
  signedInAs("student");
  await page.setViewportSize({ width: 320, height: 740 });
  await start(page, practice);
  await expectFits(page);
  await page.getByRole("radio").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio").nth(1)).toBeChecked();
  await saved(page);
  await place(page, 2).focus();
  await page.keyboard.press("Enter");
  await expect(oneQuestion(page, 2)).toBeFocused();
  await expect(place(page, 2)).toHaveAttribute("aria-current", "step");
  await page.getByRole("link", { name: "繁體中文" }).click();
  await button(page, zh.exam.review).click();
  await expectFits(page);
  await button(page, zh.exam.handIn).click();
  await expect(page).toHaveURL(/\/zh-HK\/student\/attempts\/.*\/results$/);
  await expect(page.getByText(zh.results.outcome.right).first()).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
});
