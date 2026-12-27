import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleOwnedCourse } from "../tests/support/commerce-examples";
import { exampleHome, exampleLesson, exampleStudentCourse } from "../tests/support/learning-examples";
import { button, choose, heading, signIn } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const s = en.study;
const v = en.video;
const lesson = exampleLesson("en");
const coursePath = `student/my-courses/${lesson.courseId}`;
const lessonPath = `${coursePath}/lessons/${lesson.id}`;
const video = (page: Page) => page.locator("video");
const timeOf = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);

test("a student goes from the first page through the course to a lesson and back", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.owned = (locale) => [exampleOwnedCourse(locale), { ...exampleOwnedCourse(locale), courseId: "00000000-0000-4000-a000-000000000500", title: "Old course", state: "ended" }];
  await page.goto("/en/student");
  await expect(heading(page)).toHaveText(en.home.title);
  await expect(page.getByText("Hello, Test.")).toBeVisible();
  await expect(page.getByRole("link", { name: "1 flashcard to repeat" })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("navigation", { name: "Student menu" }).getByRole("link", { name: en.nav.myCourses }).click();
  await expect(page.getByRole("link", { name: `${s.openCourse}: Old course` })).toHaveCount(0);
  await page.getByRole("link", { name: new RegExp(`^${s.openCourse}`) }).click();
  await expect(heading(page)).toHaveText(exampleStudentCourse("en").title);
  await expect(page.getByText("0 of 3 lessons done · 20% of the videos watched")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: s.continue, exact: true }).click();
  await expect(heading(page)).toHaveText(lesson.title);
  for (const name of [lesson.documents[0]!.title, lesson.tasks[0]!.title]) await expect(page.getByRole("link", { name })).toBeVisible();

  await button(page, s.markDone).click();
  await expect(page.getByRole("status").filter({ hasText: s.markedDone })).toBeVisible();
  await page.getByRole("navigation", { name: s.otherLessons }).getByRole("link").click();
  await expect(heading(page)).toHaveText(lesson.next!.title);
  await expect(page.getByText(s.emptyLesson)).toBeVisible();
});

test("the video starts only when asked, goes on where it stopped, and tells what was watched", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(`/en/${lessonPath}`);
  await expect(button(page, v.play)).toBeVisible();
  expect(site.playbacks).toHaveLength(0);
  await page.getByRole("tab", { name: v.transcript }).click();
  await expect(page.getByText(v.transcriptLater)).toBeVisible();
  await button(page, v.play).click();
  await expect.poll(() => timeOf(page)).toBeGreaterThan(1.2);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  await expect.poll(() => site.playbacks[0]!.watched[0]?.[1] ?? 0).toBeGreaterThan(0);

  // What is skipped is not watched.
  await page.getByRole("list", { name: v.transcript }).getByRole("button", { name: /The last line/ }).click();
  await expect.poll(() => timeOf(page)).toBeGreaterThan(7.2);
  await page.getByRole("tab", { name: v.chapters }).click();
  await expect(page.locator("[aria-current]").filter({ hasText: "Second half" })).toBeVisible();
  await expectAccessible(page);

  // The keyboard works from any of the buttons, and speed stays for the next video.
  await button(page, v.back10).press("k");
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  await button(page, v.back10).press("t");
  await expect(button(page, v.large)).toHaveAttribute("aria-pressed", "true");
  await choose(page, v.speed, "1.5×");
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.playbackRate)).toBe(1.5);
  const watched = site.playbacks[0]!.watched;
  expect(watched.some(([from, to]) => from < 5 && to > 5)).toBe(false);
  // Neither the address nor the place is kept on this computer.
  expect(await page.evaluate(() => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }]))).not.toMatch(/simulated|playback/);

  await page.reload();
  await expect(page.getByRole("button", { name: /^Play from 0:0[789]$/ })).toBeVisible();
  await expect(button(page, v.fromStart)).toBeVisible();
});

test("the end of the video leads to the next lesson", async ({ page, signedInAs }) => {
  signedInAs("student");
  await page.goto(`/en/${lessonPath}?at=11`);
  await button(page, "Play from 0:11").click();
  await expect(page.getByRole("link", { name: `Next lesson: ${lesson.next!.title}` })).toBeVisible();
});

test("a lost connection does not stop the video, and nothing watched is lost", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(`/en/${lessonPath}`);
  await button(page, v.play).click();
  await expect.poll(() => timeOf(page)).toBeGreaterThan(1.2);
  const { id } = site.playbacks[0]!;
  site.refuseNext(`PUT /playbacks/${id}/progress`, "PROVIDER_UNAVAILABLE");
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  await expect(page.getByRole("status").filter({ hasText: v.unsaved })).toBeVisible();
  await button(page, v.forward10).press("k");
  await expect.poll(() => timeOf(page)).toBeGreaterThan(2.5);
  await button(page, v.forward10).press("k");
  await expect(page.getByText(v.unsaved)).toBeHidden();
  expect(site.playbacks[0]!.watched[0]![0]).toBe(0);
});

test("the video stops when the access ends, and starting it can be refused", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(`/en/${lessonPath}`);
  site.refuseNext(`POST /my-courses/${lesson.courseId}/lessons/${lesson.id}/playback`, "CONFLICT");
  await button(page, v.play).click();
  await expect(page.getByRole("alert").filter({ hasText: v.tooMany })).toBeVisible();
  await button(page, v.play).click();
  await expect.poll(() => timeOf(page)).toBeGreaterThan(1.2);
  site.hasAccess = false;
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  await expect(page.getByRole("alert").filter({ hasText: v.gone })).toBeVisible();
  await expect(video(page)).toHaveCount(0);
  await page.reload();
  await expect(heading(page)).toHaveText(s.lessonGone);
  await expect(page.getByText(s.goneHelp)).toBeVisible();
  await page.goto(`/en/${coursePath}`);
  await expect(heading(page)).toHaveText(s.courseGone);
  await expectAccessible(page);
});

test("a new address is asked for before the old one ends, and the video goes on", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.clock.install();
  site.addressSeconds = 100;
  await page.goto(`/en/${lessonPath}`);
  await button(page, v.play).click();
  await expect.poll(() => timeOf(page)).toBeGreaterThan(1.2);
  await page.clock.fastForward(75_000);
  await expect.poll(() => site.playbacks.length).toBe(2);
  expect(site.requestsTo(`POST /my-courses/${lesson.courseId}/lessons/${lesson.id}/playback`)[1]!.body).toEqual({ replaces: site.playbacks[0]!.id });
  await expect.poll(() => timeOf(page)).toBeGreaterThan(1.2);
});

test("the first page and a course say what to do when there is nothing yet", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.home = { ...exampleHome, continueWith: [], recentResults: [], cardsDue: 0, mistakesOpen: 0 };
  await page.goto("/en/student");
  for (const text of [en.home.nothingToContinue, en.home.nothingDue, en.home.noResults]) await expect(page.getByText(text)).toBeVisible();
  site.outlineChange = { state: "upcoming", continueWith: null };
  await page.goto(`/en/${coursePath}`);
  await expect(page.getByText(s.notOpenYet)).toBeVisible();
  await expect(page.getByRole("link", { name: lesson.title })).toHaveCount(0);
  site.refuseNext("GET /student-home", "INTERNAL");
  await page.goto("/en/student");
  await button(page, en.action.tryAgain).click();
  await expect(page.getByText(en.home.nothingDue)).toBeVisible();
});

test("lessons work in Chinese and on a phone, and return after signing in", async ({ page, site }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  site.identity.addAccount({ email: "student@example.invalid" });
  await page.goto(`/zh-HK/${lessonPath}`);
  await page.goto(page.url().replace("/zh-HK/", "/en/"));
  await signIn(page);
  await expect(page).toHaveURL(new RegExp(`${lessonPath}$`));
  for (const path of ["student", coursePath, lessonPath]) {
    await page.goto(`/zh-HK/${path}`);
    await expect(page.getByRole("link", { name: new RegExp(`${zh.study.continue}|${exampleLesson("zh-HK").next!.title}`) }).first()).toBeVisible();
    await expectFits(page);
    await expectAccessible(page);
  }
  await button(page, zh.video.play).click();
  await expect(video(page)).toBeVisible();
  await page.getByRole("tab", { name: zh.video.transcript }).click();
  await expect(page.getByText("第一句虛構對白。")).toBeVisible();
  await expectFits(page);
});
