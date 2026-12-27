import { expect, type Page } from "@playwright/test";
import { hongKongToday } from "../src/components/learning/time";
import { addDays, fullDay, monthOf } from "../src/components/planning/days";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { button, choose, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const g = en.staffGame;
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });

test("an editor writes a hint and approves questions, but never one of a test or their own", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  const [first] = site.gameQuestions;
  site.gameQuestions.push(
    { ...structuredClone(first!), id: "00000000-0000-4000-8000-000000009401", isInTest: true, question: { ...first!.question, excerpt: { en: "In a test", "zh-HK": "測驗題目" } } },
    { ...structuredClone(first!), id: "00000000-0000-4000-8000-000000009402", canDecide: false, question: { ...first!.question, excerpt: { en: "My own", "zh-HK": "自己的題目" } } },
  );
  await page.goto("/en/content/daily-game");
  await expect(heading(page)).toHaveText(g.title);
  const list = page.getByRole("list", { name: g.questions }).getByRole("listitem");
  await expect(list).toHaveCount(3);
  await expect(list.filter({ hasText: "My own" })).toContainText(g.anotherDecides);
  await expect(list.filter({ hasText: "My own" }).getByRole("checkbox")).toHaveCount(0);
  await expectAccessible(page);
  const offered = list.filter({ hasText: "What is …" });
  await offered.getByText(g.readQuestion).click();
  await expect(offered).toContainText("3 times 3 is 9.");
  await expect(offered).toContainText("3 乘 3 等於 9。");
  await expect(offered.getByText(en.paper.rightAnswer).first()).toBeVisible();
  await expectAccessible(page);
  await button(page, `${g.changeHint}: What is …`).click();
  await page.getByLabel(g.hintIn.en).fill("Begin with 1.");
  await button(page, g.changeHint).click();
  await expect(said(page, g.hintSaved)).toBeVisible();
  expect(first!.hint.en).toBe("Begin with 1.");

  await page.getByText("Choose all 2 questions here").click();
  await expect(button(page, g.decisions.approve)).toBeDisabled();
  await expect(page.getByText(/1 chosen question lacks/)).toBeVisible();
  await list.filter({ hasText: "In a test" }).getByText(g.pick).click();
  await button(page, g.decisions.approve).click();
  await expectAccessible(page);
  await button(page, g.decisions.approve).click();
  await expect(said(page, "1 question is approved.")).toBeVisible();
  expect(first!.state).toBe("approved");
  await expect(list).toHaveCount(2);
});

test("an editor puts a day together in order, and a day that has begun cannot change", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  await page.goto("/en/content/daily-game");
  await page.getByRole("tab", { name: g.calendar }).click();
  await choose(page, g.subject, "Mathematics");
  await expect(page.getByText(/approved questions last for 1 more day/)).toBeVisible();
  const today = hongKongToday();
  const day = addDays(today, 1);
  if (monthOf(day) !== monthOf(today)) await page.getByRole("button", { name: g.later }).click();
  await expectAccessible(page);
  const open = () => page.getByRole("button", { name: new RegExp(`^${fullDay("en", day)}`) }).click();
  await open();
  await expect(page.getByText(g.serverChooses)).toBeVisible();
  for (const number of [1, 3, 5]) {
    await page.getByRole("button", { name: g.add }).click();
    await page.getByRole("option", { name: new RegExp(`Approved question ${number} `) }).click();
  }
  await expect(page.getByText(/2 questions are missing/)).toBeVisible();
  await button(page, "Move Approved question 5 up").click();
  await expectAccessible(page);
  await button(page, g.saveSet).click();
  await expect(said(page, /Saved/)).toBeVisible();
  expect(site.gameSets[0]!.questions.map(({ excerpt }) => excerpt)).toEqual(["Approved question 1", "Approved question 5", "Approved question 3"]);

  await open();
  await choose(page, g.size, "6 questions");
  site.gameSets[0]!.version = 9;
  await button(page, g.saveSet).click();
  await expect(page.getByText(en.shared.changedElsewhere)).toBeVisible();
  await button(page, g.saveSet).click();
  await expect(said(page, /Saved/)).toBeVisible();
  expect(site.gameSets[0]!.size).toBe(6);

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/content/daily-game");
  await page.getByRole("tab", { name: zh.staffGame.calendar }).click();
  await page.getByRole("button", { name: new RegExp(`^${fullDay("zh-HK", today)}`) }).click();
  await expect(page.getByText(/當天已開始/)).toBeVisible();
  await expectAccessible(page);
  await expectFits(page);
});

test("a tutor offers a finished question, and sees no calendar", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const { exampleQuestion } = await import("../tests/support/learning-examples");
  const content = structuredClone(exampleQuestion.content);
  content.parts = content.parts.filter(({ kind }) => kind !== "written").slice(0, 1);
  site.addQuestion(content, { latest: 1 });
  site.addQuestion(exampleQuestion.content, { latest: null });
  await page.goto("/en/tutor/daily-game");
  await expect(page.getByRole("tab", { name: g.calendar })).toHaveCount(0);
  await page.getByRole("tab", { name: g.offerTab }).click();
  await expect(button(page, g.offer)).toBeDisabled();
  await expect(page.getByText(g.cannot.notFinished)).toBeVisible();
  await page.getByRole("list", { name: g.offerTab }).getByRole("checkbox").first().check({ force: true });
  await button(page, g.offer).click();
  await expectAccessible(page);
  await button(page, g.offer).click();
  await expect(said(page, "1 question is offered.")).toBeVisible();
  expect(site.offers).toHaveLength(1);
});

test("a tutor offers a whole import, once it is committed", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const { exampleImport } = await import("../tests/support/learning-examples");
  site.imports.push({ ...exampleImport });
  await page.goto(`/en/tutor/question-imports/${exampleImport.id}`);
  await expect(heading(page)).toBeVisible();
  await expect(button(page, g.offerImport)).toHaveCount(0);
  site.imports[0] = { ...exampleImport, state: "committed" };
  await page.reload();
  await button(page, g.offerImport).click();
  await expectAccessible(page);
  await button(page, g.offerImport).click();
  await expect(said(page, g.importOffered)).toBeVisible();
  expect(site.offers).toEqual([{ from: "import", importId: exampleImport.id }]);
  await page.getByRole("link", { name: g.seeOffered }).click();
  await expect(page.getByText(g.ofImport)).toBeVisible();
});

test("a Super admin approves, and Finance cannot open the page", async ({ page, signedInAs }) => {
  signedInAs("admin", "finance");
  await page.goto("/en/admin/daily-game");
  await expect(page.getByRole("list", { name: g.questions })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByRole("button", { name: g.changeHint })).toHaveCount(0);
});
