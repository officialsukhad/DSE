import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { button, choose, field, heading } from "./support/identity-pages";
import { forgetAttempts, hasRealServer, inNewBrowser, newStaff, newStudent } from "./support/real-server";
import { test } from "./support/real-test";

// The whole of S03 against the real server: who writes, who decides, and what a visitor sees at each moment.
test.skip(!hasRealServer || !process.env.ADMIN_DATABASE_URL, "needs the local database and its administrator");
test.beforeAll(forgetAttempts);

const w = en.publishing;
const c = en.courseEditor;
const input = (page: Page, name: string) => page.locator(`[name="${name}"]`);
const savedNow = (page: Page) => page.getByRole("status").filter({ hasText: /^Saved\.$/ });
const said = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

async function both(page: Page, name: string, english: string, chinese: string) {
  await input(page, `${name}.en`).fill(english);
  await input(page, `${name}.zh-HK`).fill(chinese);
}
async function act(page: Page, action: string, done: string, isConfirmed = false) {
  await button(page, action).click();
  if (isConfirmed) await button(page, action).click();
  await expect(said(page, done)).toBeVisible();
}

test("a course goes from a tutor's first words to visitors and away again", async ({ page: visitor, browser, baseURL }) => {
  test.setTimeout(150_000);
  const mark = randomUUID().slice(0, 8);
  const slug = `made-up-${mark}`;
  const [english, chinese] = [`Made-up course ${mark}`, `虛構課程${mark}`];
  const [tutor, admin] = await Promise.all([inNewBrowser(browser, baseURL!), inNewBrowser(browser, baseURL!)]);
  await Promise.all([
    newStaff(tutor, "tutor", "/en/tutor/course-builder", c.listTitle),
    newStaff(admin, "admin", "/en/admin/course-approvals", c.approvalsTitle),
    newStudent(visitor),
  ]);

  await button(tutor, c.newCourse).click();
  await both(tutor, "title", english, chinese);
  await choose(tutor, c.field.subject, "Biology");
  await button(tutor, w.create).click();
  await expect(tutor).toHaveURL(/course-builder\/[0-9a-f-]{36}$/);
  const id = tutor.url().split("/").at(-1)!;
  await field(tutor, w.address).fill(slug);
  await field(tutor, c.field.price).fill("480.5");
  await field(tutor, c.field.accessDays).fill("365");
  await tutor.getByText(en.course.form.s5, { exact: true }).click();
  await tutor.getByRole("tab", { name: c.tabs.text }).click();
  await both(tutor, "summary", "A made-up summary.", "虛構摘要。");
  await both(tutor, "description", "# Who it is for\nMade-up students.", "# 適合對象\n虛構學生。");
  await button(tutor, c.addObjective).click();
  await both(tutor, "objectives.0", "Name a cell.", "說出細胞名稱。");
  await button(tutor, w.save).click();
  await expect(savedNow(tutor)).toBeVisible();
  await tutor.getByRole("tab", { name: c.tabs.outline }).click();
  await button(tutor, c.addModule).click();
  await both(tutor, "modules.0.title", "Cells", "細胞");
  await button(tutor, c.addLesson).click();
  await both(tutor, "modules.0.lessons.0.title", "The nucleus", "細胞核");
  await button(tutor, w.save).click();
  await expect(savedNow(tutor)).toBeVisible();
  await act(tutor, w.action.submit, w.done.submit);

  // Nobody outside sees it before it is published.
  const address = `/en/courses/${slug}`;
  expect((await visitor.goto(address))?.status()).toBe(404);

  const review = `/en/admin/course-approvals/${id}`;
  await admin.reload();
  await admin.getByRole("link", { name: english }).click();
  await expect(admin.getByRole("heading", { name: "The nucleus" })).toHaveCount(0);
  await expect(admin.getByText("The nucleus")).toBeVisible();
  await button(admin, w.action.return).click();
  await field(admin, w.comments).fill("Please add minutes.");
  await button(admin, w.action.return).click();
  await expect(said(admin, w.done.return)).toBeVisible();

  await tutor.reload();
  await expect(tutor.getByText("Please add minutes.").first()).toBeVisible();
  await tutor.getByRole("tab", { name: c.tabs.outline }).click();
  await button(tutor, c.openModule.replace("{name}", "Chapter 1: Cells")).click();
  await input(tutor, "modules.0.lessons.0.minutes").fill("45");
  await button(tutor, w.save).click();
  await expect(savedNow(tutor)).toBeVisible();
  await act(tutor, w.action.submit, w.done.submit);

  await admin.goto(review);
  await act(admin, w.action.approve, w.done.approve);
  expect((await visitor.goto(address))?.status()).toBe(404);
  await act(admin, w.action.publish, w.done.publish, true);

  // Found in both languages, by its page, the list and the search. The first page is built on the server.
  expect((await visitor.goto(address))?.status()).toBe(200);
  await expect(heading(visitor)).toHaveText(english);
  await expect(visitor.getByRole("complementary").getByText("HK$480.50")).toBeVisible();
  await button(visitor, en.course.save.replace("{title}", english)).click();
  await expect(button(visitor, en.course.save.replace("{title}", english))).toHaveAttribute("aria-pressed", "true");
  await visitor.goto(`/zh-HK/courses/${slug}`);
  await expect(heading(visitor)).toHaveText(chinese);
  await visitor.goto(`/en/courses?q=${encodeURIComponent(`課程${mark}`)}`);
  await expect(visitor.getByRole("heading", { name: english, level: 2 })).toBeVisible();

  // A newer version is written and reviewed while visitors keep the old one.
  await tutor.reload();
  await input(tutor, "title.en").fill(`${english} again`);
  await button(tutor, w.save).click();
  await expect(savedNow(tutor)).toBeVisible();
  await expect(field(tutor, w.address)).toHaveAttribute("readonly", "");
  await act(tutor, w.action.submit, w.done.submit);
  await visitor.goto(address);
  await expect(heading(visitor)).toHaveText(english);
  await admin.goto(review);
  await admin.locator("summary", { hasText: c.field.title }).click();
  await expect(admin.getByText(`${english} again`).last()).toBeVisible();
  await act(admin, w.action.approve, w.done.approve);
  await act(admin, w.action.publish, w.done.publish, true);
  await visitor.reload();
  await expect(heading(visitor)).toHaveText(`${english} again`);

  await button(admin, w.action.withdraw).click();
  await field(admin, w.withdrawReason).fill("The test is over.");
  await button(admin, w.action.withdraw).click();
  await expect(said(admin, w.done.withdraw)).toBeVisible();
  expect((await visitor.goto(address))?.status()).toBe(404);
  await visitor.goto(`/en/courses?q=${mark}`);
  await expect(visitor.getByText("No courses found")).toBeVisible();
  await visitor.goto("/en/student/wishlist");
  await expect(visitor.getByText(en.wishlist.emptyTitle)).toBeVisible();
});

test("site content is written, published, ordered and withdrawn", async ({ page: visitor, browser, baseURL }) => {
  test.setTimeout(120_000);
  const t = en.content;
  const mark = randomUUID().slice(0, 8);
  const editor = await inNewBrowser(browser, baseURL!);
  await newStaff(editor, "content", "/en/content/insights", t.kind.articles);

  await editor.getByRole("link", { name: t.add.articles }).click();
  await both(editor, "title", `Made-up article ${mark}`, `虛構文章${mark}`);
  await field(editor, w.address).fill(`article-${mark}`);
  await both(editor, "summary", "Made-up summary.", "虛構摘要。");
  await both(editor, "byline", "Test Editor", "測試編輯");
  await both(editor, "body", "Some words.\n\n[Courses](/en/courses)", "一些文字。");
  await button(editor, w.save).click();
  await expect(heading(editor)).toHaveText(`Made-up article ${mark}`);
  const address = `/en/insights/article-${mark}`;
  expect((await visitor.goto(address))?.status()).toBe(404);
  await act(editor, w.action.publish, w.done.publish, true);
  expect((await visitor.goto(address))?.status()).toBe(200);
  await expect(visitor.getByText("Some words.")).toBeVisible();

  await input(editor, "title.en").fill("Changed");
  await button(editor, w.save).click();
  await expect(savedNow(editor)).toBeVisible();
  await button(editor, t.restoreNamed.replace("{number}", "1")).click();
  await expect(heading(editor)).toHaveText(`Made-up article ${mark}`);

  await editor.goto("/en/content/faqs");
  for (const name of ["First", "Second"]) {
    await editor.getByRole("link", { name: t.add.faqs }).click();
    await both(editor, "question", `${name} ${mark}`, `${name} ${mark}`);
    await both(editor, "answer", "Yes.", "是。");
    await button(editor, w.save).click();
    await expect(heading(editor)).toHaveText(`${name} ${mark}`);
    await act(editor, w.action.publish, w.done.publish, true);
    await editor.getByRole("link", { name: w.backToList }).click();
  }
  await button(editor, w.moveUpNamed.replace("{name}", `Second ${mark}`)).click();
  await button(editor, t.saveOrder).click();
  await expect(said(editor, t.orderSaved)).toBeVisible();
  await visitor.goto("/en/help");
  await expect(visitor.locator("summary", { hasText: mark })).toHaveText([`Second ${mark}`, `First ${mark}`]);

  // Nothing made up stays public on this database.
  for (const name of ["First", "Second"]) {
    await editor.goto("/en/content/faqs");
    await editor.getByRole("link", { name: `${name} ${mark}` }).click();
    await button(editor, w.action.withdraw).click();
    await field(editor, w.withdrawReason).fill("The test is over.");
    await button(editor, w.action.withdraw).click();
    await expect(said(editor, w.done.withdraw)).toBeVisible();
  }
});
