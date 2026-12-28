import { expect, type Page } from "@playwright/test";
import type { Material } from "../src/contracts/materials";
import type { CourseDraft } from "../src/contracts/publishing";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { exampleDocument, exampleVideo } from "../tests/support/learning-examples";
import { button, choose, defaultEmail, field, heading } from "./support/identity-pages";
import type { LearningServer } from "./support/learning-server";
import { islandNotes } from "./support/made-up-pdf";
import { expectAccessible, expectFits, test } from "./support/site-test";

const w = en.publishing;
const v = en.videos;
const d = en.documents;
const inBoth = (label: string, language: "en" | "zh-HK") => w.inLanguage.replace("{field}", label).replace("{language}", w.language[language]);
const said = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text });
const alertWith = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });

function ownCourse(page: Page, site: LearningServer, content: CourseDraft = algebraDraft, change = {}) {
  const viewer = site.identity.readyViewer(page.context())!;
  return site.addCourse(content, { ownerId: viewer.id, ownerName: "Tai Man Chan", ...change });
}
const withMaterials = (materials: Material[]): CourseDraft => ({
  ...algebraDraft,
  modules: algebraDraft.modules.map((module, index) => ({
    ...module,
    lessons: module.lessons.map((lesson, place) => (index === 0 && place === 0 ? { ...lesson, materials } : lesson)),
  })),
});

/** Chooses a file from the button that opens the computer's window. */
async function pick(page: Page, name: string | RegExp, file: { name: string; mimeType: string; buffer: Buffer }) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name, exact: typeof name === "string" }).click();
  await (await chooser).setFiles(file);
}
const film = { name: "island.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(200_000, 1) };
const pdf = { name: "island.pdf", mimeType: "application/pdf", buffer: islandNotes };

test("a tutor uploads a video, names its chapters and adds captions", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const course = ownCourse(page, site);
  await page.goto("/en/tutor/videos");
  await expect(page.getByText(v.none)).toBeVisible();
  await button(page, v.add).click();
  await button(page, v.upload).click();
  await expect(alertWith(page, v.chooseFirst)).toBeVisible();
  await pick(page, v.chooseFile, { ...film, name: "island.txt", mimeType: "text/plain" });
  await expect(alertWith(page, en.files.refused.wrongType)).toBeVisible();
  await field(page, inBoth(en.courseEditor.field.title, "en")).fill("The island");
  await field(page, inBoth(en.courseEditor.field.title, "zh-HK")).fill("小島");
  await pick(page, v.chooseFile, film);
  await button(page, v.upload).click();

  // Its own page shows what happens to the file, up to the end.
  await expect(page).toHaveURL(/\/en\/tutor\/videos\/[0-9a-f-]{36}$/);
  await expect(heading(page)).toHaveText("The island");
  await expect(button(page, en.video.play)).toBeVisible();
  const [video] = site.videos;
  expect(site.arrived.size).toBe(1);
  expect(site.requestsTo("POST /videos")[0]!.body).toEqual({
    courseId: course.id,
    title: { en: "The island", "zh-HK": "小島" },
    fileName: "island.mp4",
    type: "video/mp4",
    bytes: 200_000,
  });

  await button(page, v.addChapter).click();
  await button(page, v.addChapter).click();
  const chapter = (index: number, part: string) => page.locator(`[name="chapters.${index}.${part}"]`);
  await chapter(0, "at").fill("0:06");
  await chapter(0, "title.en").fill("The storm");
  await chapter(0, "title.zh-HK").fill("暴風雨");
  await chapter(1, "at").fill("1:00");
  await chapter(1, "title.en").fill("The beach");
  await chapter(1, "title.zh-HK").fill("沙灘");
  await button(page, w.save).click();
  await expect(page.getByRole("group", { name: w.checkThese })).toContainText("The video ends at 0:12");
  await chapter(1, "at").fill("0:00");
  // The message below the field goes away when the field is left.
  await page.keyboard.press("Tab");

  // Captions change the video as well, and that does not touch what is typed.
  await pick(page, /^Add captions: English/, { name: "island.vtt", mimeType: "text/vtt", buffer: Buffer.from("no captions") });
  await expect(alertWith(page, v.badCaptions)).toBeVisible();
  await pick(page, /^Add captions: English/, { name: "island.vtt", mimeType: "", buffer: Buffer.from("\uFEFFWEBVTT\n\n00:00.000 --> 00:02.000\nHello\n") });
  await expect(said(page, v.captionsSaved)).toBeVisible();
  await expect(chapter(1, "title.en")).toHaveValue("The beach");
  await button(page, w.save).click();
  await expect(said(page, /^Saved\.$/)).toBeVisible();
  expect(video!.chapters.map(({ atSeconds }) => atSeconds)).toEqual([0, 6]);

  await button(page, en.video.play).click();
  await expect(page.locator("video")).toBeVisible();
  const transcript = page.getByRole("list", { name: en.video.transcript });
  await transcript.getByRole("button", { name: /The second line/ }).click();
  await expect(transcript.locator("[aria-current]")).toContainText("The second line");
  expect(await page.locator("video").evaluate((element: HTMLVideoElement) => element.textTracks.length)).toBe(1);
  await expectAccessible(page);
  // The address of the player is nowhere that lasts.
  expect(await page.evaluate(() => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }]))).not.toContain("simulated-videos");
});

test("a broken video upload can be tried again, and goes on while the tutor moves around", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const course = ownCourse(page, site);
  site.videos.push({ ...exampleVideo, courseId: course.id, state: "waiting", durationSeconds: null, chapters: [], captions: [] });
  site.breaksUpload = true;
  site.videoResult = "processing";
  await page.goto(`/en/tutor/videos/${exampleVideo.id}`);
  await expect(page.getByText(v.noFile)).toBeVisible();
  await pick(page, v.chooseFile, film);
  await expect(alertWith(page, "island.mp4 could not be sent")).toBeVisible();
  await pick(page, v.chooseFile, film);
  await expect(said(page, v.preparing)).toBeVisible();
  site.videoResult = "failed";
  // The page also reads the video by itself after sending, and on a busy computer it can find the failure before we ask.
  const look = button(page, en.files.look);
  await expect(async () => {
    if (await look.isVisible()) await look.click({ timeout: 1000 });
    await expect(page.getByText(v.failed)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expectAccessible(page);

  site.options = { ...site.options, canUploadVideos: false };
  await page.reload();
  await expect(page.getByText(v.off)).toBeVisible();
  await expect(button(page, v.chooseFile)).toBeHidden();
});

test("a video goes to the video company in parts, and nothing about it stays on the computer", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const course = ownCourse(page, site);
  site.uploadsBy = "tus";
  site.videos.push({ ...exampleVideo, courseId: course.id, state: "waiting", durationSeconds: null, chapters: [], captions: [] });
  await page.goto(`/en/tutor/videos/${exampleVideo.id}`);
  await pick(page, v.chooseFile, film);
  await expect(button(page, en.video.play)).toBeVisible();
  expect([...site.arrived.keys()]).toEqual([`/files/${exampleVideo.id}`]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes("tus")))).toEqual([]);
});

test("a tutor adds notes, finishes them, and tells students what is new", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  ownCourse(page, site);
  await page.goto("/en/tutor/notes");
  await button(page, d.add).click();
  await field(page, inBoth(en.courseEditor.field.title, "en")).fill("Island notes");
  await field(page, inBoth(en.courseEditor.field.title, "zh-HK")).fill("小島筆記");
  await button(page, w.create).click();
  await expect(heading(page)).toHaveText("Island notes");
  await expect(page.getByText(d.needsFile)).toBeVisible();

  site.fileCheck = "unsafe";
  await pick(page, d.choose, pdf);
  await expect(alertWith(page, en.files.refused.unsafe)).toBeVisible();
  site.fileCheck = "ready";
  await pick(page, d.choose, pdf);
  await expect(page.getByRole("group", { name: "Page 1 of 3" })).toContainText("The made-up island");
  await button(page, w.save).click();
  await expect(said(page, /^Saved\.$/)).toBeVisible();
  expect(site.received.filter(({ method, path }) => method === "PUT" && path.startsWith("/managed-documents/")).at(-1)!.body).toMatchObject({ pages: 3 });
  await button(page, "Finish version 1").click();
  await expect(page.getByText("Version 1 is finished, and nothing has changed since.")).toBeVisible();

  // Only the title changes, and the pages are still sent.
  await field(page, inBoth(en.courseEditor.field.title, "en")).fill("More island notes");
  await button(page, w.save).click();
  await field(page, `${d.change} ${en.form.optional}`).or(page.getByLabel(d.change)).first().fill("A new last page");
  await button(page, "Finish version 2").click();
  await expect(page.getByText("A new last page")).toBeVisible();
  expect(site.documents[0]!.versions).toMatchObject([{ number: 2, pages: 3, change: "A new last page" }, { number: 1, change: "" }]);
  await page.getByRole("button", { name: en.pdf.next }).click();
  await expect(page.getByRole("group", { name: "Page 2 of 3" })).toContainText("The second page");
  await expectAccessible(page);

  site.inUse.add(site.documents[0]!.id);
  await button(page, w.action.archive).click();
  await expect(alertWith(page, en.items.inUse)).toBeVisible();
});

test("a tutor chooses what a lesson holds, with one version in the whole course", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  const notes: Material = { kind: "document", id: exampleDocument.id, number: 1, canDownload: false };
  const course = ownCourse(page, site, withMaterials([notes]));
  const lessons = course.working!.content.modules[0]!.lessons;
  course.working!.content.modules[0]!.lessons = [lessons[0]!, { ...lessons[1]!, materials: [notes] }];
  site.videos.push({ ...exampleVideo, courseId: course.id }, { ...exampleVideo, id: "00000000-0000-4000-a000-000000000777", courseId: course.id, state: "processing", durationSeconds: null });
  site.documents.push({ ...exampleDocument, courseId: course.id, latest: 2, versions: [{ ...exampleDocument.versions[0]!, number: 2 }, ...exampleDocument.versions] });
  await page.goto(`/en/tutor/course-builder/${course.id}`);
  await page.getByRole("tab", { name: en.courseEditor.tabs.outline }).click();
  await page.getByRole("button", { name: /^Edit the lessons of Chapter 1/ }).click();
  const lesson = (number: number) => page.getByRole("group", { name: `Lesson ${number}, ${en.courseEditor.field.materials}` });
  await expect(lesson(1)).toContainText("1 item is not in the list");
  await lesson(1).getByRole("button", { name: en.materials.add }).click();
  await page.getByRole("option", { name: "Video: Example video" }).click();
  await expect(lesson(1).getByRole("link", { name: "Example video" })).toBeVisible();

  await expect(lesson(1)).toContainText("Version 2 is newer.");
  await lesson(1).getByRole("button", { name: en.materials.version }).click();
  await page.getByRole("option", { name: "Version 2" }).click();
  await lesson(2).getByText(en.materials.canDownload).click();
  await expect(lesson(1).getByRole("checkbox")).toBeChecked();
  await expectAccessible(page);
  await button(page, w.save).click();
  await expect(said(page, /^Saved\.$/)).toBeVisible();
  const changed = { ...notes, number: 2, canDownload: true };
  expect(course.working!.content.modules[0]!.lessons.map(({ materials }) => materials)).toEqual([[changed, { kind: "video", id: exampleVideo.id }], [changed]]);

  // What the server refuses about a lesson's materials leads to that lesson.
  site.refuseNext(`POST /managed-courses/${course.id}/actions`, "VALIDATION_FAILED", {
    fields: [{ path: "content.modules.0.lessons.1.materials", code: "INVALID_FORMAT" }],
  });
  await button(page, w.action.submit).click();
  await expect(page.getByText(en.materials.refused)).toBeVisible();
});

test("a Super admin opens each material before approving", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const course = site.addCourse(
    withMaterials([
      { kind: "video", id: exampleVideo.id },
      { kind: "document", id: exampleDocument.id, number: 1, canDownload: true },
    ]),
    { working: null },
  );
  course.working = { number: 1, state: "inReview", publishAt: null, content: withMaterials([{ kind: "video", id: exampleVideo.id }, { kind: "document", id: exampleDocument.id, number: 1, canDownload: true }]) };
  site.videos.push({ ...exampleVideo, courseId: course.id });
  site.documents.push({ ...exampleDocument, courseId: course.id });
  await page.goto(`/en/admin/course-approvals/${course.id}`);
  await expect(said(page, "0 of 2 opened")).toBeVisible();
  await page.getByRole("button", { name: `Open: Notes · Version 1 · ${en.materials.canDownload}` }).click();
  await expect(page.getByRole("group", { name: "Page 1 of 3" })).toContainText("Every island here is invented.");
  await page.getByRole("button", { name: "Open: Video" }).click();
  await button(page, en.video.play).click();
  await expect(page.locator("video")).toBeVisible();
  await expect(said(page, "2 of 2 opened")).toBeVisible();
  await expectAccessible(page);
});

test("the pages for videos and notes work in Chinese, on a phone and without a course", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  signedInAs("tutor");
  await page.goto("/zh-HK/tutor/videos");
  await expect(page.getByText(zh.items.noCourse)).toBeVisible();
  const course = ownCourse(page, site);
  site.videos.push({ ...exampleVideo, courseId: course.id });
  site.documents.push({ ...exampleDocument, courseId: course.id });
  for (const path of ["videos", `videos/${exampleVideo.id}`, "notes", `notes/${exampleDocument.id}`]) {
    await page.goto(`/zh-HK/tutor/${path}`);
    await expect(page.getByText(/示例(影片|筆記)/).first()).toBeVisible();
    await expectFits(page);
    await expectAccessible(page);
  }
  await page.goto("/en/tutor/videos/00000000-0000-4000-a000-000000000999");
  await expect(page.getByText(en.error.notFound.title)).toBeVisible();
});

test("choosing a course on one page keeps it on the others", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  ownCourse(page, site);
  ownCourse(page, site, { ...algebraDraft, title: { en: "Second course", "zh-HK": "第二個課程" }, slug: "second" });
  await page.goto("/en/tutor/videos");
  await choose(page, en.items.course, algebraDraft.title.en);
  await page.getByRole("navigation", { name: "Tutor menu" }).getByRole("link", { name: en.nav.digitalNotes }).click();
  await expect(heading(page)).toHaveText(en.nav.digitalNotes);
  await expect(page.getByRole("button", { name: en.items.course })).toContainText(algebraDraft.title.en);
  expect(site.identity.accounts.has(defaultEmail)).toBe(true);
});
