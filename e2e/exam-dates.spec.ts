import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { operationsIds } from "../tests/support/operations-examples";
import { button, choose, confirmHeld, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const e = en.examDates;
const r = en.releases;
const releasePage = (workspace: string) => `/en/${workspace}/reference-data/exam-dates/${operationsIds.release}`;

test("a student counts the days to each exam and sees where the dates come from", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.examDates!.items.push({ ...site.examDates!.items[0]!, id: operationsIds.entry, subject: "biology", title: "Biology Paper 1", day: "2028-05-02", startsAt: null });
  await page.goto("/en/student/exam-calendar");
  await expect(heading(page)).toHaveText(e.title);
  const exams = page.getByRole("region").getByRole("listitem");
  await expect(exams).toHaveCount(1);
  await expect(exams).toContainText("Mathematics Paper 1");
  await expect(exams).toContainText("In 463 days");
  await expect(page.getByRole("link", { name: "Example Examinations Office" })).toHaveAttribute("href", "https://example.test/dates");
  await expect(page.getByText(/Last compared on 5 January 2027/)).toBeVisible();
  await page.getByText(e.mineOnly).click();
  await expect(exams).toHaveCount(2);
  await expect(exams.last()).toContainText(e.noTime);
  await expectAccessible(page);

  const [download] = await Promise.all([page.waitForEvent("download"), button(page, e.file).click()]);
  expect(download.suggestedFilename()).toBe("exams-2028.ics");
  const file = await readFile(await download.path(), "utf8");
  expect(file).toContain("SUMMARY:Mathematics Paper 1");
  expect(file).toContain("DTSTART;VALUE=DATE:20280502");

  await choose(page, e.year, "2029");
  await expect(page.getByText("There are no checked dates for 2029 yet")).toBeVisible();
  await expect(page.getByRole("link", { name: e.official })).toHaveAttribute("href", "https://www.hkeaa.edu.hk/");
  await expect(exams).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/student/exam-calendar");
  await expect(heading(page)).toHaveText(zh.examDates.title);
  await expectFits(page);
});

test("a content editor enters dates, keeps typed text through a conflict, and cannot publish them", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  await page.goto("/en/content/reference-data");
  await expect(page.getByRole("link", { name: "Exam dates 2028, release 1" })).toBeVisible();
  await button(page, r.newExamDates).click();
  await choose(page, r.year, "2029");
  await button(page, r.newExamDates).click();
  await expect(heading(page)).toHaveText("Exam dates 2029, release 1");

  await page.goto(releasePage("content"));
  await button(page, r.addDate).click();
  await button(page, r.save).click();
  const second = page.getByRole("group", { name: "Date 2" });
  await expect(second.getByLabel(r.day)).toBeFocused();
  await second.getByLabel(r.titleEn).fill("Mathematics Paper 2");
  await second.getByLabel(r.titleZh).fill("數學 卷二");
  await second.getByLabel(r.day).fill("2028-04-13");
  await expect(button(page, r.action.submit)).toBeDisabled();
  await expectAccessible(page);
  site.examReleases.at(-1)!.version = 5;
  await button(page, r.save).click();
  await expect(page.getByText(en.kept.changedElsewhere)).toBeVisible();
  await expect(second.getByLabel(r.titleEn)).toHaveValue("Mathematics Paper 2");
  await button(page, en.kept.keepMine).click();
  await button(page, r.save).click();
  await expect(page.getByRole("status").filter({ hasText: r.saved })).toBeVisible();
  expect(site.examReleases.at(-1)!.items.map(({ title, subject, startsAt }) => [title.en, subject, startsAt])).toEqual([
    ["Mathematics Paper 1", "mathematics", "08:30"],
    ["Mathematics Paper 2", null, null],
  ]);

  await button(page, r.action.submit).click();
  await button(page, r.action.submit).click();
  await expect(page.getByRole("status").filter({ hasText: r.done.submit })).toBeVisible();
  await expect(page.getByText(r.waitsForOther)).toBeVisible();
  await expect(page.getByLabel(r.titleEn)).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(r.action.publish) })).toHaveCount(0);
});

test("another person compares the dates, sends them back with a reason, and publishes them", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  site.examReleases[0]!.state = "inReview";
  await page.goto(releasePage("admin"));
  await expect(page.getByText("數學 卷一")).toBeVisible();
  await expect(button(page, r.save)).toHaveCount(0);
  await button(page, r.action.return).click();
  await button(page, r.action.return).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await page.getByLabel(r.noteLabel).fill("Paper 1 starts at 8:15.");
  await button(page, r.action.return).click();
  await expect(page.getByRole("status").filter({ hasText: r.done.return })).toBeVisible();
  await expect(page.getByText("Note: Paper 1 starts at 8:15.")).toBeVisible();

  site.examReleases[0]!.state = "inReview";
  await page.reload();
  await button(page, r.action.publish).click();
  await expectAccessible(page);
  await confirmHeld(page, r.action.publish);
  await expect(page.getByRole("status").filter({ hasText: r.done.publish })).toBeVisible();
  expect(site.examReleases[0]!.state).toBe("published");
  await expect(button(page, r.action.withdraw)).toBeVisible();
});

test("other staff cannot open the dates", async ({ page, signedInAs }) => {
  signedInAs("finance");
  await page.goto("/en/admin/reference-data");
  await expect(page.getByText(r.introPage)).toHaveCount(0);
});
