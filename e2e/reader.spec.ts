import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleStudentDocument, learningIds } from "../tests/support/learning-examples";
import { button, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const r = en.reader;
const n = en.notes;
const path = `student/notes/${learningIds.document}`;
const text = (page: Page, words: string) => page.locator("[data-page] span").getByText(words, { exact: true });
const mark = (page: Page) => page.locator("[data-page] > span[data-colour]");
const place = (page: number, quote: string | null = null) => ({
  kind: "document" as const,
  documentId: learningIds.document,
  number: 1,
  page,
  areas: quote ? [{ x: 0.1, y: 0.1, width: 0.3, height: 0.05 }] : [],
  quote,
});
const note = {
  id: "00000000-0000-4000-a000-000000000701",
  version: 1,
  kind: "note" as const,
  text: "Old words.",
  colour: "blue" as const,
  folderId: null,
  place: place(1),
  placeTitle: "Example notes",
  canOpenPlace: true,
  createdAt: "2027-01-05T02:00:00.000Z",
  updatedAt: "2027-01-05T02:00:00.000Z",
};
/** Selects a whole line of the page, as pressing it three times does. */
const select = (page: Page, words: string) => text(page, words).click({ clickCount: 3 });

test("a student turns pages, searches, and comes back to the same page", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(`/en/${path}`);
  await expect(heading(page)).toHaveText(exampleStudentDocument("en").title);
  await expect(text(page, "The made-up island")).toBeVisible();
  await expect(page.getByRole("link", { name: r.download })).toHaveCount(0);
  await expectAccessible(page);

  await button(page, en.pdf.next).click();
  await expect(text(page, "The second page")).toBeVisible();
  await button(page, en.pdf.next).press("ArrowRight");
  await expect(text(page, "The last page")).toBeVisible();
  await expect(button(page, en.pdf.next)).toBeDisabled();
  await page.getByLabel(r.pageField, { exact: true }).fill("1");
  await button(page, r.go).click();
  await expect(text(page, "The made-up island")).toBeVisible();

  await page.getByRole("searchbox").fill("ISLAND");
  await button(page, r.find).click();
  await expect(page.getByText("1 of 3, on page 1")).toBeVisible();
  await expect(page.locator("[data-found]")).toHaveCount(2);
  await button(page, r.nextMatch).click();
  await button(page, r.nextMatch).click();
  await expect(page.getByText("3 of 3, on page 2")).toBeVisible();
  await expect(page.locator("[data-found][data-current]")).toHaveCount(1);
  await page.getByRole("searchbox").fill("volcano");
  await button(page, r.find).click();
  await expect(page.getByText("Nothing found for “volcano”.")).toBeVisible();

  await expect.poll(() => site.places.get(1)).toBe(2);
  await page.reload();
  await expect(text(page, "The second page")).toBeVisible();
  // Zoom makes the page larger than its room.
  const width = async () => (await page.locator("[data-page]").boundingBox())!.width;
  const before = await width();
  await button(page, en.pdf.zoomIn).click();
  await expect.poll(width).toBeGreaterThan(before * 1.2);
});

test("a student highlights, writes a note, bookmarks a page and deletes", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(`/en/${path}`);
  await select(page, "Every island here is invented.");
  await button(page, n.colours.green).click();
  await expect(mark(page)).toHaveCount(1);
  expect(site.notes[0]).toMatchObject({ kind: "highlight", colour: "green", text: null, place: { page: 1, quote: "Every island here is invented." } });
  const [area] = (site.notes[0]!.place as ReturnType<typeof place>).areas;
  const drawn = (await page.locator("[data-page]").boundingBox())!;
  const line = (await text(page, "Every island here is invented.").boundingBox())!;
  expect(Math.abs(area!.x * drawn.width - (line.x - drawn.x))).toBeLessThan(4);

  // Without a mouse: what a search found can be highlighted.
  await page.getByRole("searchbox").fill("made-up");
  await page.getByRole("searchbox").press("Enter");
  await button(page, r.writeAbout).click();
  await page.getByLabel(n.words).fill("Remember this.");
  await page.getByRole("radio", { name: n.colours.pink }).check();
  await button(page, n.save).click();
  await expect(page.getByRole("complementary").getByText("Remember this.")).toBeVisible();
  expect(site.notes[0]).toMatchObject({ kind: "note", colour: "pink", place: { quote: "made-up" } });

  await button(page, r.bookmark).click();
  await expect(button(page, r.bookmark)).toHaveAttribute("aria-pressed", "true");
  await button(page, r.bookmark).click();
  await expect(button(page, r.bookmark)).toHaveAttribute("aria-pressed", "false");
  await expectAccessible(page);

  await page.getByRole("tab", { name: "All pages (2)" }).click();
  await button(page, n.delete).first().click();
  await button(page, n.deleteYes).first().click();
  await expect(page.getByRole("tab", { name: "All pages (1)" })).toBeVisible();
  expect(site.notes).toHaveLength(1);
});

test("a typed note stays on turning pages, a lost reply makes no second one, and another version is shown", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.notes = [{ ...note }];
  await page.goto(`/en/${path}`);
  await button(page, "Write a note for page 1").click();
  await button(page, n.save).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await page.getByLabel(n.words).fill("From page one.");
  await button(page, en.pdf.next).click();
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(heading(page)).toHaveText(exampleStudentDocument("zh-HK").title);
  await expect(text(page, "The second page")).toBeVisible();
  await page.goBack();
  await button(page, en.pdf.previous).click();
  await button(page, "Write a note for page 1").click();
  await expect(page.getByLabel(n.words)).toHaveValue("From page one.");
  site.loseNext("POST /notes");
  await button(page, n.save).click();
  await expect(page.getByLabel(n.words)).toHaveValue("From page one.");
  await button(page, n.save).click();
  await expect(page.getByRole("complementary").getByText("From page one.")).toBeVisible();
  expect(site.notes).toHaveLength(2);

  const old = page.locator(`#note-${note.id}`);
  await old.getByRole("button", { name: n.edit }).click();
  await old.getByLabel(n.words).fill("My words.");
  Object.assign(site.notes.find(({ id }) => id === note.id)!, { text: "Their words.", version: 5 });
  await old.getByRole("button", { name: n.save }).click();
  await expect(old.getByText("Their words.")).toBeVisible();
  await expect(old.getByLabel(n.words)).toHaveValue("My words.");
  await old.getByRole("button", { name: n.keepMine }).click();
  await old.getByRole("button", { name: n.save }).click();
  await expect(old.getByText("My words.")).toBeVisible();
  expect(site.notes.find(({ id }) => id === note.id)).toMatchObject({ text: "My words.", version: 6 });
});

test("a newer version is told, an older one keeps its notes, and the end of access closes it", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.documentChange = { latest: 2, update: { change: "One more example." }, canDownload: true };
  site.notes = [{ ...note, place: place(1, "The made-up island") }];
  await page.goto(`/en/${path}`);
  await expect(page.getByText(r.isNew)).toBeVisible();
  await expect(page.getByText("One more example.")).toBeVisible();
  await expect(page.getByRole("link", { name: r.download })).toHaveAttribute("href", /content\?download=1$/);
  await expect(page.getByText(r.nothingOnPage)).toBeVisible();
  await page.goto(`/en/${path}?number=1&page=1`);
  await expect(page.getByText("You are reading version 1. Version 2 is newer.")).toBeVisible();
  await expect(mark(page)).toHaveCount(1);
  await expect(page.getByText("Old words.")).toBeVisible();

  site.hasAccess = false;
  await button(page, en.pdf.next).click();
  await expect(page.getByRole("alert").filter({ hasText: en.pdf.gone })).toBeVisible();
  await page.reload();
  await expect(heading(page)).toHaveText(r.gone);
  await expect(page.getByText(r.goneHelp)).toBeVisible();
});

test("a link to a page wins over the page that was open, until the student turns it", async ({ page, signedInAs }) => {
  signedInAs("student");
  await page.goto(`/en/${path}`);
  await expect(text(page, "The made-up island")).toBeVisible();
  await button(page, en.pdf.next).click();
  await expect(page.getByRole("textbox", { name: r.pageField })).toHaveValue("2");
  // As a link inside the site does.
  await page.evaluate((address) => history.pushState(null, "", address), `/en/${path}?page=1`);
  await expect(page.getByRole("textbox", { name: r.pageField })).toHaveValue("1");
  await button(page, en.pdf.next).click();
  await expect(page.getByRole("textbox", { name: r.pageField })).toHaveValue("2");
  await expect(page).not.toHaveURL(/page=/);
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(page.getByRole("textbox", { name: zh.reader.pageField })).toHaveValue("2");
});

test("a file or notes that do not load can be tried again", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.refuseNext("GET /notes", "INTERNAL");
  await page.route("**/files/*/content*", (route) => route.abort(), { times: 1 });
  await page.goto(`/en/${path}`);
  await expect(page.getByText(en.pdf.failed)).toBeVisible();
  await button(page, en.action.tryAgain).click();
  await expect(text(page, "The made-up island")).toBeVisible();
  await expect(page.getByText(r.notesFailed)).toBeVisible();
  await button(page, en.action.tryAgain).click();
  await expect(page.getByText(r.nothingOnPage)).toBeVisible();
});

test("the reader works in Chinese, on a phone and at 200% zoom", async ({ page, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  signedInAs("student");
  await page.goto(`/zh-HK/${path}`);
  await expect(text(page, "The made-up island")).toBeVisible();
  await select(page, "The made-up island");
  await expect(page.getByRole("group", { name: zh.reader.highlight })).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
  await button(page, zh.notes.colours.blue).click();
  await expect(mark(page)).toHaveCount(1);
});
