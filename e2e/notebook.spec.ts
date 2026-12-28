import { expect } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { commerceIds } from "../tests/support/commerce-examples";
import { exampleLesson, exampleNote, learningIds } from "../tests/support/learning-examples";
import { button, choose, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const b = en.notebook;
const n = en.notes;
const lesson = exampleLesson("en");
const lessonPath = `student/my-courses/${lesson.courseId}/lessons/${lesson.id}`;
const onPage = (kind: "highlight" | "bookmark", id: string) => ({
  ...exampleNote,
  id,
  kind,
  text: null,
  place: { kind: "document" as const, documentId: learningIds.document, number: 1, page: 2, areas: [], quote: kind === "highlight" ? "A storm came." : null },
});
const notes = () => [{ ...exampleNote }, onPage("highlight", "00000000-0000-4000-a000-000000000711"), onPage("bookmark", "00000000-0000-4000-a000-000000000712")];

test("a student writes notes, sorts them into folders and finds them", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/notebook");
  await expect(page.getByText(b.nothing.note)).toBeVisible();
  await expectAccessible(page);
  await button(page, b.newFolder).click();
  await button(page, b.saveFolder).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await page.getByLabel(b.folderName).fill("Algebra");
  await button(page, b.saveFolder).click();
  await expect(page.getByText("The folder “Algebra” is saved.")).toBeFocused();

  await button(page, b.write).click();
  await page.getByRole("textbox", { name: n.words, exact: true }).fill("Signs change <b>here</b>.");
  await choose(page, n.folder, "Algebra");
  await button(page, n.save).click();
  // What a student types is never read as HTML.
  await expect(page.getByText("Signs change <b>here</b>.")).toBeVisible();
  await button(page, b.write).click();
  await page.getByRole("textbox", { name: n.words, exact: true }).fill("Another one.");
  await button(page, n.save).click();
  await expect(page.getByRole("list", { name: b.kinds.note }).getByRole("listitem")).toHaveCount(2);

  await choose(page, b.folder, "Algebra (1)");
  await expect(page.getByText("Another one.")).toBeHidden();
  await choose(page, b.folder, b.allFolders);
  await page.getByRole("searchbox").fill("another");
  await button(page, b.find).click();
  await expect(page.getByText("Signs change")).toBeHidden();
  await expect(page.getByText("Another one.")).toBeVisible();
  await page.getByRole("searchbox").fill("nowhere");
  await button(page, b.find).click();
  await expect(page.getByText(b.noneFound)).toBeVisible();
  await page.getByRole("searchbox").fill("");

  await button(page, "Rename: Algebra").click();
  await page.getByLabel(b.folderName).fill("Signs");
  await button(page, b.saveFolder).click();
  await button(page, "Delete “Signs”").click();
  await button(page, b.deleteFolderYes).click();
  await expect(page.getByText("The folder “Signs” is deleted.")).toBeFocused();
  expect(site.folders).toEqual([]);
  await expect(page.getByText("Signs change")).toBeVisible();
  expect(site.notes.every(({ folderId }) => folderId === null)).toBe(true);
});

test("notes lead to their place, and stay without it when the access ends", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.notes = notes();
  await page.goto("/en/student/notebook");
  await expect(page.getByRole("link", { name: "Factorising, at 2:05" })).toHaveAttribute("href", new RegExp(`${lesson.id}\\?at=125$`));
  await choose(page, b.show, b.kinds.highlight);
  await page.getByRole("link", { name: "Example notes, page 2" }).click();
  await expect(page.getByText("A storm came to the island at night.")).toBeVisible();
  await page.getByRole("navigation", { name: "Student menu" }).getByRole("link", { name: b.savedTitle }).click();
  await expect(page.getByRole("link", { name: "Example notes, page 2" })).toBeVisible();
  await expectAccessible(page);

  site.hasAccess = false;
  await page.goto("/en/student/notebook");
  await expect(page.getByText("Check the sign.")).toBeVisible();
  await expect(page.getByText(`Factorising, at 2:05 · ${b.closed}`)).toBeVisible();
  await choose(page, b.show, b.kinds.highlight);
  await expect(page.getByText("A storm came.")).toHaveCount(0);
  await button(page, n.delete).click();
  await button(page, n.deleteYes).first().click();
  await expect(page.getByText(b.nothing.highlight)).toBeVisible();
});

test("a note is written at a moment of the video, and a lesson is saved", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(`/en/${lessonPath}?at=5`);
  await page.getByRole("tab", { name: en.video.notes }).click();
  await button(page, "Write a note at 0:05").click();
  await page.getByRole("textbox", { name: n.words, exact: true }).fill("k and l are letters here");
  await button(page, n.save).click();
  expect(site.notes[0]).toMatchObject({ place: { kind: "lesson", lessonId: lesson.id, atSeconds: 5 } });
  await button(page, "Play from 0:05").first().click();
  await expect(page.locator("video")).toBeVisible();
  await button(page, en.study.save).click();
  await expect(button(page, en.study.save)).toHaveAttribute("aria-pressed", "true");
  await page.goto("/en/student/saved");
  await page.getByRole("link", { name: lesson.title }).click();
  await expect(heading(page)).toHaveText(lesson.title);
});

test("the list of notes tells what is new, and everything works in Chinese on a phone", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  signedInAs("student");
  site.documentChange = { latest: 2, update: { change: "One more example." } };
  site.notes = notes();
  site.folders = [{ id: "00000000-0000-4000-a000-000000000713", name: "代數" }];
  for (const [path, text] of [
    ["notes", zh.reader.newVersion],
    ["notebook", "代數（0 則）"],
    ["saved", "示例筆記，第 2 頁"],
  ] as const) {
    await page.goto(`/zh-HK/student/${path}`);
    await expect(page.getByText(text).last()).toBeVisible();
    await expectFits(page);
    await expectAccessible(page);
  }
  site.hasAccess = false;
  await page.goto("/zh-HK/student/notes");
  await expect(page.getByText(zh.reader.none)).toBeVisible();
});

test("Finance sees how much was used before deciding", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  site.refuseNext(`GET /managed-refunds/${commerceIds.refund}/usage`, "INTERNAL");
  await page.goto(`/en/finance/refunds/${commerceIds.refund}`);
  const usage = page.getByRole("region", { name: en.staffRefunds.usage.title });
  await usage.getByRole("button", { name: en.action.tryAgain }).click();
  await expect(usage.getByText("20% of the videos watched")).toBeVisible();
  await expect(usage.getByText(en.staffRefunds.usage.honest)).toBeVisible();
  await expectAccessible(page);
});

test("Finance sees the places of a group as figures of everybody together", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  site.usage = { placesTaken: 4, deletedAccounts: 1, courses: [{ ...site.usage.courses[0]!, lessonsOpened: 12, lessons: 10 }] };
  await page.setViewportSize({ width: 320, height: 800 });
  for (const [locale, words] of [["en", ["Places taken: 4. The figures below are for all these people together.", "12 lessons opened in total. The course has 10.", "1 of these people has deleted their account. Their place still counts, but what they used is no longer known, so the real figures can be higher."]], ["zh-HK", ["已使用 4 個名額。以下數字為所有成員的總和。", "合共開啟 12 個課堂，課程共有 10 個。", "其中 1 人已刪除帳戶。相關名額仍然計算在內，但使用記錄已不存在，因此實際數字可能更高。"]]] as const) {
    await page.goto(`/${locale}/finance/refunds/${commerceIds.refund}`);
    for (const text of words) await expect(page.getByText(text, { exact: true })).toBeVisible();
    await expectFits(page);
    await expectAccessible(page);
  }
  // Nobody has deleted their account, so nothing is said about it.
  site.usage.deletedAccounts = 0;
  await page.goto(`/en/finance/refunds/${commerceIds.refund}`);
  await expect(page.getByText("Places taken: 4.")).toBeVisible();
  await expect(page.getByText("deleted their account")).toHaveCount(0);
});
