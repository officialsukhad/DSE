import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleEntries, operationsIds } from "../tests/support/operations-examples";
import { button, choose, chooseExactly, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const p = en.planner;
const title = "Quadratic equations";
const dayCell = (page: Page, day: string) => page.locator(`[data-drop="${day}"]`);
const card = (page: Page, day: string, text = title) => dayCell(page, day).getByRole("listitem").filter({ hasText: text });
const more = (page: Page, text = title) => page.getByRole("button", { name: `More for ${text}` });
const said = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

test("a new student sets up a plan, looks at what does not fit, and accepts it", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  Object.assign(site.plan, { version: 0, settings: null, reminders: { dailyAt: null, weekly: false } });
  site.entries = [];
  await page.goto("/en/student/planner");
  await expect(heading(page)).toHaveText(p.title);
  await button(page, p.saveSettings).click();
  await expect(page.getByText(en.form.required).first()).toBeVisible();
  await expect(page.getByText(p.problem.noSubjects)).toBeVisible();
  expect(site.requestsTo("PUT /study-plan")).toEqual([]);

  await choose(page, p.examYear, "2028");
  await choose(page, p.form, "S5");
  await chooseExactly(page, p.addSubject, "Mathematics");
  await choose(page, "Grade you aim for in Mathematics", "5**");
  await page.getByLabel(/Topics you find hard in Mathematics/).fill("Circles\n\nCircles\nLogarithms");
  await page.getByLabel("Tuesday").fill("999");
  await button(page, p.saveSettings).click();
  await expect(page.getByText("Enter a value from 0 to 720")).toBeVisible();
  await expect(page.getByLabel("Tuesday")).toBeFocused();
  await page.getByLabel("Tuesday").fill("60");
  await page.getByText(p.daily).click();
  await expectAccessible(page);
  await button(page, p.saveSettings).click();
  await expect(said(page, p.settingsSaved)).toBeVisible();
  expect(site.plan.settings).toMatchObject({ examYear: 2028, form: "s5", subjects: [{ subject: "mathematics", target: "5**", weakTopics: ["Circles", "Logarithms"] }], weekdayMinutes: [0, 60, 0, 0, 0, 0, 0], sessionMinutes: 30, weeklyGoalMinutes: null });
  expect(site.plan.reminders).toEqual({ dailyAt: "18:30", weekly: false });

  site.proposal.moved = [];
  await button(page, p.workOut).click();
  await expect(page.getByText(p.doesNotFit)).toBeVisible();
  await expect(page.getByText(/Mock paper \(120 minutes\), due Wed, 6 Jan, has no place/)).toBeVisible();
  await expect(page.getByText(/90 minutes planned, and you have 60/)).toBeVisible();
  expect(site.entries).toEqual([]);
  await expectAccessible(page);
  await button(page, p.accept).click();
  await expect(said(page, p.accepted)).toBeVisible();
  await expect(card(page, "2027-01-06")).toHaveCount(1);
});

test("an entry is finished, moved by its menu and by dragging, and removed", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/en/student/planner");
  await expect(card(page, "2027-01-05")).toContainText(p.reasons.weakTopic);
  await expect(dayCell(page, "2027-01-06")).toContainText("Example essay");
  await expect(card(page, "2027-01-05").getByRole("link", { name: `Open: ${title}` })).toHaveAttribute("href", /\/lessons\//);
  await expectAccessible(page);

  await more(page).click();
  await page.getByRole("menuitem", { name: p.moveTomorrow }).click();
  await expect(said(page, "is now on Wed, 6 Jan")).toBeVisible();
  await expect(card(page, "2027-01-06")).toContainText(p.kept);

  const handle = (await card(page, "2027-01-06").getByTestId("handle").boundingBox())!;
  const target = (await dayCell(page, "2027-01-08").boundingBox())!;
  await page.mouse.move(handle.x + 5, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(target.x + 40, target.y + 100, { steps: 5 });
  await page.mouse.up();
  await expect(card(page, "2027-01-08")).toBeVisible();
  expect(site.requestsTo("PUT /study-plan/entries/*").length + site.requestsTo(`PUT /study-plan/entries/${operationsIds.entry}`).length).toBeGreaterThan(1);

  await page.getByText(title, { exact: true }).click();
  await expect(said(page, "is done")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: `Done: ${title}` })).toBeChecked();
  await more(page).click();
  await page.getByRole("menuitem", { name: p.remove }).click();
  await expect(said(page, "no longer in your plan")).toBeVisible();
  expect(site.entries).toEqual([]);
});

test("something of one's own is added, and a lost reply adds it once", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/planner");
  await button(page, p.add).click();
  await page.getByLabel(p.field.title, { exact: true }).fill("Read a chapter");
  await page.getByLabel(p.field.minutes).fill("2");
  await button(page, p.addSave).click();
  await expect(page.getByText("Enter a value from 5 to 480")).toBeVisible();
  await page.getByLabel(p.field.minutes).fill("25");
  site.loseNext("POST /study-plan/entries");
  await button(page, p.addSave).click();
  await expect(page.getByText(en.state.writeUnconfirmed)).toBeVisible();
  await expect(page.getByLabel(p.field.title, { exact: true })).toHaveValue("Read a chapter");
  await button(page, p.addSave).click();
  await expect(card(page, "2027-01-05", "Read a chapter")).toBeVisible();
  expect(site.entries.filter((entry) => entry.title === "Read a chapter")).toHaveLength(1);
});

test("an entry changed on another device shows both, and typed words outlast a change of language", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/planner");
  await more(page).click();
  await page.getByRole("menuitem", { name: p.edit }).click();
  await page.getByLabel(p.field.title, { exact: true }).fill("Typed here");
  Object.assign(site.entries[0]!, { title: "Typed there", day: "2027-01-20", version: 2 });
  await button(page, p.save).click();
  await expect(page.getByRole("alert").filter({ hasText: "Typed there" })).toBeVisible();
  await expectAccessible(page);
  await button(page, en.kept.keepMine).click();
  await button(page, p.save).click();
  await expect(said(page, p.saved)).toBeVisible();
  expect(site.entries[0]).toMatchObject({ title: "Typed here", version: 3 });

  // The page reads the entries again after saving. A change before that would not be one from elsewhere.
  await expect(page.getByText("Typed here", { exact: true })).toBeVisible();
  // One press on something that was changed elsewhere since shows the newest plan and changes nothing.
  site.entries[0]!.version = 9;
  await page.getByText("Typed here", { exact: true }).click();
  await expect(said(page, p.changedElsewhere)).toBeVisible();
  expect(site.entries[0]!.isDone).toBe(false);
});

test("what was missed gets new days, and a proposal that is too old is asked for again", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.entries[0]!.day = "2026-12-30";
  site.proposal = { ...site.proposal, added: [], overloadedDays: [], notPlaced: [], moved: [{ entryId: operationsIds.entry, title, from: "2026-12-30", to: "2027-01-07" }] };
  await page.goto("/en/student/planner");
  await expect(page.getByText("1 thing was planned and not done.")).toBeVisible();
  await button(page, p.catchUp).click();
  await expect(page.getByText(/from Wed, 30 Dec to Thu, 7 Jan/)).toBeVisible();
  expect(site.requestsTo("POST /study-plan/proposals")[0]!.body).toEqual({ kind: "catchUp", version: 1 });
  site.plan.version = 2;
  await button(page, p.accept).click();
  await expect(page.getByText(p.tooOld)).toBeVisible();
  await button(page, p.askAgain).click();
  await button(page, p.accept).click();
  await expect(card(page, "2027-01-07")).toBeVisible();
});

test("study time is saved once, also after a failure", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.clock.install();
  await page.goto("/en/student/planner");
  await more(page).click();
  await page.getByRole("menuitem", { name: p.studyThis }).click();
  await expect(page.getByText(`You study: ${title}`)).toBeVisible();
  await button(page, en.shared.timer.start).click();
  await page.clock.runFor("12:00");
  // It goes on while the student looks at another page.
  await page.getByRole("navigation").getByRole("link", { name: en.nav.mistakeBook }).first().click();
  await expect(heading(page)).toHaveText(en.mistakes.title);
  await page.clock.runFor("03:00");
  await page.getByRole("navigation").getByRole("link", { name: en.nav.studyPlanner }).first().click();
  site.refuseNext("POST /study-sessions", "PROVIDER_UNAVAILABLE");
  await button(page, en.shared.timer.finish).click();
  await expect(page.getByText("15 minutes of study not saved yet.")).toBeVisible();
  await button(page, p.saveSession).click();
  await expect(said(page, "15 minutes of study saved.")).toBeVisible();
  const [first, second] = site.requestsTo("POST /study-sessions").map(({ body }) => body as { id: string; entryId: string; seconds: number });
  expect(second).toEqual(first);
  expect(first).toMatchObject({ entryId: operationsIds.entry, subject: "mathematics" });
  expect(site.sessions.size).toBe(1);
});

test("the calendar file has the days that are shown, in the time of Hong Kong", async ({ page, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/planner");
  const waiting = page.waitForEvent("download");
  await button(page, p.file).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe("study-plan-2027-01-04.ics");
  const text = await readFile(await download.path(), "utf8");
  expect(text).toContain("DTSTART:20270105T110000Z");
  expect(text).toContain("SUMMARY:Due: Example essay");
});

test("a month, a day and the home page show the plan, in both languages and on a phone", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.entries.push({ ...exampleEntries.entries[0]!, id: operationsIds.proposal, title: "An own entry", minutes: 60, source: "own", isKept: true, reason: null, link: { kind: "none" } });
  await page.goto("/en/student/planner");
  await expect(dayCell(page, "2027-01-05")).toContainText("30 minutes more than you have.");
  await button(page, en.shared.views.month).click();
  await expect(page.getByRole("table", { name: "January 2027" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: /^Open Tuesday,? 5 January 2027/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Tue, 5 Jan" })).toBeVisible();
  await page.goto("/en/student");
  const today = page.getByRole("region", { name: p.todayTitle });
  await expect(today.getByRole("listitem")).toHaveCount(2);
  await expectAccessible(page);

  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/zh-HK/student/planner");
  await expect(page.getByText("已計劃 90 分鐘，可用 60 分鐘。", { exact: false })).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
  await button(page, zh.shared.views.month).click();
  await expect(page.getByRole("table")).toBeVisible();
  await expectFits(page);
  await button(page, zh.planner.settings).click();
  await expect(button(page, zh.planner.saveSettings)).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
});

test("a switched-off planner says so, and leaves the home page whole", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.refuseNext("GET /study-plan", "FEATURE_UNAVAILABLE");
  await page.goto("/en/student");
  await expect(page.getByRole("heading", { name: en.home.results })).toBeVisible();
  await expect(page.getByText(p.todayTitle)).toHaveCount(0);
});
