import { expect } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { button, choose, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const p = en.performance;
const c = en.coursePerformance;

test("a student sees figures with what they were counted from, and too little is no zero", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/performance");
  await expect(heading(page)).toHaveText(p.title);
  const figure = (label: string) => page.getByRole("main").locator("dl > div").filter({ hasText: label });
  await expect(figure(p.figure.accuracy)).toContainText("75%");
  await expect(figure(p.figure.accuracy)).toContainText("from 20 answers");
  await expect(figure(p.figure.timed)).toContainText("Your goal: 5 hours");
  await expect(page.getByRole("link", { name: "Go through 2 open mistakes" })).toHaveAttribute("href", "/en/student/mistakes");
  await expect(page.getByText("Not enough yet: 3 of 10 answers").first()).toBeVisible();
  await expect(page.getByText(p.targetsHelp)).toBeVisible();
  await expectAccessible(page);

  site.performance.accuracy = { state: "insufficient", of: 9, needed: 10 };
  site.performance.secondsPerAnswer = null;
  await choose(page, p.time, "Last 7 days");
  await expect(figure(p.figure.accuracy)).toContainText("Not enough yet: 9 of 10 answers");
  await expect(figure(p.figure.accuracy)).not.toContainText("%");
  await expect(figure(p.figure.speed)).toContainText(p.notEnough);
  expect(site.requestsTo("GET /performance").at(-1)!.query.get("days")).toBe("7");
  site.performance.accuracy = { state: "ready", percent: 0, of: 10 };
  await choose(page, p.time, "Last 90 days");
  await expect(figure(p.figure.accuracy)).toContainText("0%");
  await expect(figure(p.figure.accuracy)).toContainText("from 10 answers");
});

test("a week stands beside the week before, and prints without the menu", async ({ page, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student");
  await page.getByRole("link", { name: p.openWeek }).click();
  await expect(heading(page)).toHaveText(p.weekTitle);
  await expect(page.getByText(p.stillOpen)).toBeVisible();
  await expect(page.getByText("Before: 30 minutes.").first()).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(button(page, p.print)).toBeHidden();
  await expect(page.getByRole("navigation").first()).toBeHidden();
  await page.emulateMedia({ media: null });
  await page.goto("/en/student/performance/2026-12");
  await expect(heading(page)).toHaveText(p.monthTitle);
  await expect(page.getByText(p.final)).toBeVisible();
  await expect(page.getByText(p.noBefore)).toBeVisible();
  await page.goto("/en/student/performance/2020-W01");
  await expect(page.getByText(p.noSuchPeriod)).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/student/performance");
  await expect(heading(page)).toHaveText(zh.performance.title);
  await expectFits(page);
});

test("a tutor sees the figures and students of a course, and nothing private", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  site.addCourse(algebraDraft, { ownerId: site.identity.readyViewer(page.context())!.id, ownerName: "Tai Man Chan" });
  await page.goto("/en/tutor/performance");
  await expect(page.getByRole("cell", { name: "1 finished, 1 started" })).toBeVisible();
  await expect(page.getByText(/Example practice: 1 attempt. Average: Not enough yet: 3 of 10 answers/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: c.openStudents }).click();
  await expect(page.getByText("2 of 4 lessons done")).toBeVisible();
  await expect(page.getByText(c.privacy)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("searchbox", { name: c.search }).fill("Nobody");
  await expect(page.getByText(c.noMatch)).toBeVisible();
  site.courseStudents = [];
  await page.goto("/en/tutor/students");
  await expect(page.getByText(c.noStudents)).toBeVisible();
});

test("a student cannot open a tutor's figures", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/tutor/students");
  await expect(page.getByText(c.studentsIntro)).toHaveCount(0);
  expect(site.requestsTo("GET /managed-courses/*/students")).toEqual([]);
});
