import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { button, choose, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const l = en.library;
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });
const list = (page: Page) => page.getByRole("list", { name: l.list }).getByRole("listitem");
const published = { working: null, live: { number: 1, state: "published" as const, since: "2026-12-01T00:00:00.000Z", content: algebraDraft } };

test("a Super admin sees who teaches how much, orders the home page, and moves a course", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const course = site.addCourse(algebraDraft, published);
  await page.goto("/en/admin/tutors");
  await expect(heading(page)).toHaveText(l.tutors);
  await expect(page.getByRole("list", { name: l.tutors }).getByRole("listitem").first()).toContainText("2 courses · 14 students");
  await expect(page.getByText(l.noFeatured)).toBeVisible();
  const names = site.courses("en").slice(0, 2).map(({ title }) => title);
  await choose(page, l.addCourse, names[0]!);
  await choose(page, l.addCourse, names[1]!);
  await button(page, `Move ${names[1]} up`).click();
  await expectAccessible(page);
  site.featured.version = 3;
  await button(page, l.saveFeatured).click();
  await expect(said(page, l.featuredChanged)).toBeVisible();
  await expect(page.getByRole("list", { name: l.featured }).getByRole("listitem").first()).toContainText(names[1]!);
  await button(page, l.saveFeatured).click();
  await expect(said(page, l.featuredSaved)).toBeVisible();
  expect(site.featured.courseIds).toEqual([site.courses("en")[1]!.id, site.courses("en")[0]!.id]);

  await page.goto("/en");
  const home = page.locator("section").filter({ has: page.getByRole("heading", { name: en.site.featured }) });
  await expect(home.getByRole("heading", { level: 3 })).toHaveText([names[1]!, names[0]!]);
  await expect(page.getByRole("heading", { name: en.site.newest })).toHaveCount(0);
  await page.goto("/en/admin/tutors");

  await page.getByRole("link", { name: l.toProfiles }).click();
  await expect(heading(page)).toHaveText(en.content.kind.tutors);
  await expect(heading(page)).toBeFocused();

  await page.goto(`/en/admin/course-approvals/${course.id}`);
  await button(page, l.moveCourse).click();
  await choose(page, l.newTutor, "Second Tutor (No course)");
  await field(page, l.reason).fill("The first tutor is leaving.");
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await confirmHeld(page, l.moveCourse);
  await proveIdentity(page);
  await expect(said(page, l.moved)).toBeVisible();
  await expect(page.getByText("Now: Second Tutor")).toBeVisible();
});

test("a tutor copies an own course into a new draft", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const viewer = site.identity.readyViewer(page.context())!;
  const course = site.addCourse(algebraDraft, { ...published, ownerId: viewer.id, ownerName: "Tai Man Chan" });
  await page.goto(`/en/tutor/course-builder/${course.id}`);
  await button(page, l.copyCourse).click();
  await field(page, l.titleEn).fill("Algebra, next year");
  await button(page, l.copyCourse).click();
  await expect(said(page, l.copied)).toBeVisible();
  await page.getByRole("link", { name: l.openCopy }).click();
  await expect(heading(page)).toHaveText("Algebra, next year");
});

test("the library and the videos can be looked through, and an unknown figure says so", async ({ page, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin/content-library");
  await expect(list(page)).toHaveCount(2);
  await choose(page, l.use, l.unused);
  await expect(list(page)).toHaveCount(1);
  await expect(list(page)).toContainText(l.states.failed);
  await choose(page, l.state, l.states.ready);
  await expect(list(page)).toHaveCount(0);
  await page.goto("/en/admin/content-library?state=ready");
  await expect(list(page)).toHaveCount(1);
  await expectAccessible(page);
  await page.goto("/en/admin/video-management");
  await expect(page.getByText(l.noFigures)).toBeVisible();
  await expect(page.getByText(l.unknown, { exact: true })).toHaveCount(3);
  await expect(list(page)).toHaveCount(1);
  await expectAccessible(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/admin/video-management");
  await expect(heading(page)).toHaveText(zh.library.videos);
  await expectFits(page);
});

test("Content reads the notes, answers a reported mistake and sees what failed", async ({ page, signedInAs }) => {
  signedInAs("content");
  await page.goto("/en/content/notes");
  await expect(list(page)).toHaveCount(1);
  await page.goto("/en/content/review");
  await expect(page.getByRole("list", { name: l.failedItems })).toContainText("Failed notes");
  await expectAccessible(page);
  await page.getByRole("button", { name: new RegExp(`^${en.staffFeedback.answer}`) }).click();
  await choose(page, en.staffFeedback.result, en.feedback.states.done);
  await button(page, en.staffFeedback.answer).click();
  await expect(said(page, en.staffFeedback.answered)).toBeVisible();
  await expect(page.getByText(l.noMistakes)).toBeVisible();
  await page.goto("/en/admin/content-library");
  await expect(page.getByText(en.error.forbidden.title)).toBeVisible();
});
