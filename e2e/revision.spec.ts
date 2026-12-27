import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleFlashcard, exampleMistake, exampleNote, exampleRevisionTask } from "../tests/support/learning-examples";
import { button, choose, heading } from "./support/identity-pages";
import type { LearningServer } from "./support/learning-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const m = en.mistakes;
const r = en.revision;
const c = en.cards;
const k = en.kept;
const secondId = "00000000-0000-4000-8000-000000000933";

function withMistakes(site: LearningServer) {
  site.mistakes = [structuredClone(exampleMistake), { ...structuredClone(exampleMistake), id: secondId, topic: "Lines", reason: null }];
}
/** Due since long ago, whatever day the test runs on. */
const dueCard = { ...exampleFlashcard, dueOn: "2026-01-05" };
const list = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
const line = (page: Page, name: string, text: string) => list(page, name).locator("> li").filter({ hasText: text });

test("a student writes why, resolves a mistake, and tries the others again", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  withMistakes(site);
  await page.goto("/en/student/mistakes");
  await expect(heading(page)).toHaveText(m.title);
  const lines = line(page, m.list, "Lines");
  await expect(lines.getByText(en.paper.rightAnswer)).toBeHidden();
  await lines.locator("summary").click();
  await expect(lines.getByText(en.paper.rightAnswer)).toBeVisible();
  await expectAccessible(page);

  await lines.getByRole("button", { name: m.why }).click();
  await choose(page, m.whyLabel, m.reasons.misread);
  await page.locator("[name=note]").fill("Read the sign");
  await button(page, m.save).click();
  await expect(lines.getByText("Read the sign")).toBeVisible();
  expect(site.mistakes[1]).toMatchObject({ reason: "misread", note: "Read the sign", isResolved: false });

  await line(page, m.list, "Quadratic").getByRole("button", { name: m.resolve }).click();
  await expect(page.getByText(m.nowResolved)).toBeFocused();
  await expect(list(page, m.list).locator("> li")).toHaveCount(1);
  await choose(page, m.show, m.resolvedOnes);
  await expect(line(page, m.list, "Quadratic")).toBeVisible();
  await choose(page, m.show, m.openOnes);
  await page.getByText(m.choose).click();
  await button(page, "Try the chosen one again").click();
  await expect(page).toHaveURL(/\/student\/attempts\//);
  expect(site.requestsTo("POST /attempts")[0]!.body).toEqual({ from: "mistakes", mistakeIds: [secondId] });
});

test("a reason that changed on another device shows both", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  withMistakes(site);
  await page.goto("/en/student/mistakes");
  await line(page, m.list, "Lines").getByRole("button", { name: m.why }).click();
  await page.locator("[name=note]").fill("Typed here");
  site.edit(site.mistakes[1]!, { note: "Typed there" });
  await button(page, m.save).click();
  const both = page.getByRole("alert").filter({ hasText: k.changedElsewhere });
  await expect(both).toContainText("Typed there");
  await expect(page.locator("[name=note]")).toHaveValue("Typed here");
  await button(page, k.keepMine).click();
  await button(page, m.save).click();
  await expect(page.getByText("Typed here")).toBeVisible();
  expect(site.mistakes[1]!.note).toBe("Typed here");

  // The answer key was corrected meanwhile.
  await line(page, m.list, "Lines").getByRole("button", { name: m.changeWhy }).click();
  await page.locator("[name=note]").fill("Not lost");
  site.mistakes.pop();
  await button(page, m.save).click();
  await expect(page.getByText(k.notHereAnyMore)).toBeVisible();
  await expect(page.locator("[name=note]")).toHaveValue("Not lost");
});

test("revision tasks from a mistake and by hand, done and deleted", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  withMistakes(site);
  site.revisionTasks = [structuredClone({ ...exampleRevisionTask, about: { kind: "none" as const } })];
  await page.goto("/en/student/mistakes");
  const lines = line(page, m.list, "Lines");
  await lines.getByRole("button", { name: r.plan }).click();
  await page.locator("[name=dueOn]").fill("2027-02-03");
  await button(page, r.save).click();
  await expect(lines.getByText(r.planned)).toBeVisible();
  await expect(line(page, r.title, "Lines")).toContainText("On 3 February 2027");
  expect(site.revisionTasks[1]).toMatchObject({ title: "Lines", dueOn: "2027-02-03", about: { kind: "mistake", mistakeId: secondId } });

  await button(page, `${r.markDone}: Lines`).click();
  await expect(button(page, `${r.markOpen}: Lines`)).toBeVisible();
  site.edit(site.revisionTasks[0]!, { title: "Renamed there" });
  await button(page, `${r.markDone}: ${exampleRevisionTask.title}`).click();
  await expect(page.getByText(r.changedElsewhere)).toBeVisible();
  await expect(line(page, r.title, "Renamed there")).toBeVisible();

  await button(page, r.add).click();
  await button(page, r.save).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await page.locator("[name=title]").fill("Read chapter 2");
  site.loseNext("POST /revision-tasks");
  await button(page, r.save).click();
  await button(page, r.save).click();
  await expect(line(page, r.title, "Read chapter 2")).toHaveCount(1);
  expect(site.revisionTasks).toHaveLength(3);
  await line(page, r.title, "Read chapter 2").getByRole("button", { name: r.delete }).click();
  await page.getByRole("group", { name: r.deleteQuestion }).getByRole("button", { name: r.deleteYes }).click();
  await expect(line(page, r.title, "Read chapter 2")).toHaveCount(0);
  await expectAccessible(page);
});

test("cards that are due are repeated, by keyboard, until none is left", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.cards = [
    { ...dueCard, front: "What is \\(\\sqrt{9}\\)?" },
    { ...dueCard, id: secondId, front: "Capital of France", back: "Paris", box: 2 },
  ];
  await page.goto("/en/student/flashcards");
  await expect(page.getByText("2 cards are due today.")).toBeVisible();
  await button(page, c.start).click();
  await expect(page.locator(".katex").first()).toBeVisible();
  await expect(page.getByRole("group", { name: c.back })).toHaveCount(0);
  await button(page, c.showBack).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: c.back })).toBeFocused();
  await expect(page.getByRole("button", { name: c.ratings.easy })).toContainText("in 3 days");
  await expectAccessible(page);
  await page.getByRole("button", { name: c.ratings.again }).click();
  const front = page.getByRole("group", { name: c.front });
  await expect(front).toHaveText("Capital of France");
  await expect(front).toBeFocused();
  await button(page, c.showBack).click();
  await expect(page.getByRole("button", { name: c.ratings.good })).toContainText("in 7 days");
  // Repeated on a phone in the meantime.
  site.edit(site.cards[1]!, { dueOn: "2099-01-01" });
  await page.getByRole("button", { name: c.ratings.good }).click();
  await expect(page.getByText(c.changedElsewhere)).toBeVisible();
  await button(page, c.showBack).click();
  await page.getByRole("button", { name: c.ratings.good }).click();
  await expect(page.getByText("You have repeated cards 2 times. Nothing more is due today.")).toBeFocused();
  await expect(page.getByText("No cards are due today.")).toBeVisible();
  expect(site.cards[0]).toMatchObject({ box: 1, lastRating: "good" });
});

test("cards are written, searched, changed on both sides and deleted", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/flashcards");
  await expect(page.getByText(c.none)).toBeVisible();
  await button(page, c.write).click();
  await page.locator("[name=front]").fill("<b>H2O</b>");
  await button(page, c.save).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await page.locator("[name=back]").fill("Water");
  await page.keyboard.press("Tab");
  // What is typed stays when the language changes.
  await page.getByRole("link", { name: "繁體中文" }).click();
  await button(page, zh.cards.write).click();
  await expect(page.locator("[name=back]")).toHaveValue("Water");
  await button(page, zh.cards.save).click();
  const card = list(page, zh.cards.all).locator("> li");
  await expect(card).toContainText("<b>H2O</b>");
  await expect(page.getByText("今天有 1 張溫習卡要重溫。")).toBeVisible();
  await expectAccessible(page);

  await page.goto("/en/student/flashcards");
  await page.getByRole("searchbox", { name: c.search }).fill("nothing");
  await button(page, c.find).click();
  await expect(page.getByText(c.noneFound)).toBeVisible();
  await page.getByRole("searchbox", { name: c.search }).fill("water");
  await button(page, c.find).click();
  await line(page, c.all, "H2O").getByRole("button", { name: c.edit }).click();
  await page.locator("[name=back]").fill("Water, a liquid");
  site.cards.pop();
  await button(page, c.save).click();
  await expect(page.getByText(k.deletedElsewhere)).toBeVisible();
  await button(page, k.saveAsNew).click();
  await expect.poll(() => site.cards.map(({ back }) => back)).toEqual(["Water, a liquid"]);
});

test("a card from a note and one from a mistake", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  withMistakes(site);
  site.notes = [structuredClone(exampleNote)];
  await page.goto("/en/student/mistakes");
  await line(page, m.list, "Lines").getByRole("button", { name: c.make }).click();
  await expect(page.locator("[name=back]")).toHaveValue(/^B\. 3/);
  await button(page, c.save).click();
  await expect(page.getByRole("link", { name: c.made })).toBeVisible();
  expect(site.cards[0]).toMatchObject({ topic: "Lines", noteId: null });

  await page.goto("/en/student/notebook");
  if (exampleNote.kind === "highlight") await choose(page, en.notebook.show, en.notebook.kinds.highlight);
  await button(page, c.make).click();
  await page.locator("[name=front]").fill("My question");
  await button(page, c.save).click();
  await page.getByRole("link", { name: c.made }).click();
  await expect(line(page, c.all, "My question")).toBeVisible();
  expect(site.cards[0]!.noteId).toBe(exampleNote.id);
});

test("the pages fit a phone in Chinese, and say what to do when they are empty", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/zh-HK/student/mistakes");
  await expect(page.getByText(zh.mistakes.noneHelp)).toBeVisible();
  await expectFits(page);
  withMistakes(site);
  site.cards = [structuredClone(dueCard)];
  await page.reload();
  await expect(list(page, zh.mistakes.list).locator("> li")).toHaveCount(2);
  await expectFits(page);
  await expectAccessible(page);
  await page.goto("/zh-HK/student/flashcards");
  await button(page, zh.cards.start).click();
  await button(page, zh.cards.showBack).click();
  await expectFits(page);
  await expectAccessible(page);
});
