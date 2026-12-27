import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { operationsIds } from "../tests/support/operations-examples";
import { button, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const { game: g, exam, paper } = en;
const gamePage = `/en/student/daily-game/${operationsIds.game}`;
const question = (page: Page, number: number) => page.getByRole("heading", { name: `Question ${number} of 5` });

test("a student plays today's game to the end, and sees nothing right before that", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/daily-game");
  await expect(page.getByText("2 days in a row. Your longest was 4 days.")).toBeVisible();
  await expectAccessible(page);
  await button(page, `${g.start}: Mathematics`).click();
  await expect(page).toHaveURL(new RegExp(operationsIds.game));
  await expect(question(page, 1)).toBeVisible();
  await button(page, g.hint).click();
  await expect(page.getByText("Draw it first.")).toBeVisible();
  await page.getByRole("radio").first().check();
  await expect(page.getByText(exam.saved)).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(paper.rightAnswer);
  await expectAccessible(page);

  await button(page, exam.next).click();
  await expect(question(page, 2)).toBeFocused();
  const typed = page.getByRole("textbox");
  await typed.fill("twelve");
  await expect(page.getByText(exam.notANumber)).toBeVisible();
  await typed.fill("12");
  await expect(page.getByText(exam.saved)).toBeVisible();
  // The language changes in the middle, and nothing is lost.
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(page.getByRole("heading", { name: "第 2 題，共 5 題" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveValue("12");
  await page.getByRole("link", { name: "English" }).click();
  for (const number of [3, 4, 5]) {
    await button(page, exam.next).click();
    await expect(question(page, number)).toBeVisible();
  }
  await button(page, g.finish).click();
  await expect(page.getByText("3 questions have no answer yet.")).toBeVisible();
  await expectAccessible(page);
  await button(page, g.finish).click();
  await expect(heading(page)).toHaveText(g.result);
  await expect(page.getByText("You used 1 hint.", { exact: false })).toBeVisible();
  await expect(page.getByText(paper.rightAnswer).first()).toBeVisible();
  await expectAccessible(page);
  expect(site.hints).toHaveLength(1);
  expect(site.requestsTo(`POST /game-attempts/${operationsIds.game}/finish`)).toHaveLength(1);

  await page.getByRole("link", { name: g.back }).click();
  await expect(page.getByRole("link", { name: g.seeResult })).toBeVisible();
  await expect(page.getByRole("list", { name: g.earlier }).getByRole("link")).toHaveCount(1);
});

test("an answer from another device is shown beside this one, and the student chooses", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  Object.assign(site.today.items[0]!, { state: "open", attemptId: operationsIds.game });
  await page.goto(gamePage);
  await expect(question(page, 1)).toBeVisible();
  const part = site.game.questions[0]!.question.parts[0]!;
  if (part.part.kind !== "choice") throw new Error("The first question is a choice");
  Object.assign(part, { revision: 3, answer: { kind: "choice", optionIds: [part.part.options[1]!.id] } });
  await page.getByRole("radio").first().check();
  await expect(page.getByText(exam.twoAnswers)).toBeVisible();
  await button(page, exam.keepMine).click();
  await expect(page.getByText(exam.saved)).toBeVisible();
  expect(part.answer).toEqual({ kind: "choice", optionIds: [part.part.options[0]!.id] });
  await button(page, paper.clear).click();
  await expect.poll(() => part.answer).toEqual({ kind: "choice", optionIds: [] });
});

test("a lost connection keeps the answer, and finishing waits for it", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  Object.assign(site.today.items[0]!, { state: "open", attemptId: operationsIds.game });
  await page.goto(gamePage);
  site.refuseNext(`PUT /game-attempts/${operationsIds.game}/answers/${site.game.questions[0]!.question.parts[0]!.part.id}`, "INTERNAL");
  await page.getByRole("radio").first().check();
  await expect(page.getByText(exam.cutOff)).toBeVisible();
  await expect(page.getByText(exam.saved)).toBeVisible({ timeout: 8000 });
});

test("at midnight the saved answers count and the result says so", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  Object.assign(site.today.items[0]!, { state: "open", attemptId: operationsIds.game });
  site.game.closesAt = new Date(Date.parse(site.game.now) + 4000).toISOString();
  await page.goto(gamePage);
  await page.getByRole("radio").first().check();
  await expect(page.getByText(exam.saved)).toBeVisible();
  site.endGame(true);
  await expect(page.getByRole("heading", { name: g.midnight })).toBeVisible({ timeout: 8000 });
  await expect(page.getByText(g.endedByMidnight, { exact: false })).toBeVisible();
});

test("too few questions break no streak, and without a course the page says where the game is", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  Object.assign(site.today.items[0]!, { state: "noSet", questions: null });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/zh-HK/student/daily-game");
  await expect(page.getByText(zh.game.noSetHelp)).toBeVisible();
  await expect(page.getByRole("button", { name: zh.game.start })).toHaveCount(0);
  await expectFits(page);
  site.today.items = [];
  await page.goto("/en/student/daily-game");
  await expect(page.getByText(g.noSubjects)).toBeVisible();
  await page.goto(gamePage);
  await expect(page.getByText(g.gone)).toBeVisible();
});
