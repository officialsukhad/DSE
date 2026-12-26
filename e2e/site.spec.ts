import { expect } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { exampleArticle, exampleFaq, exampleIds, examplePage, exampleReview, exampleTutor } from "../tests/support/catalogue-examples";
import { button, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const s = en.site;
const reviews = (locale: "en" | "zh-HK") =>
  ["One", "Two", "Three"].map((quote, index) => ({ ...exampleReview(locale), id: `00000000-0000-4000-a000-00000000000${index}`, quote }));

test("the home page shows every part that is published", async ({ page }) => {
  await page.goto("/en");
  await expect(heading(page)).toHaveText(en.brand.name);
  for (const title of [s.subjects, s.newest, s.batches, s.tutors, s.articles, s.reviews, s.faqs]) {
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
  // Nothing of these types is published, so they are left out.
  await expect(page.getByRole("heading", { name: s.notes, exact: true })).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("Class of 24 students");
  await page.getByRole("link", { name: "Biology" }).click();
  await expect(page).toHaveURL(/\/en\/courses\?subject=biology$/);
});

test("the home page uses the words that staff publish", async ({ page, site }) => {
  site.pages = (locale) => [
    { ...examplePage(locale), key: "home", title: "Made-up welcome", body: [] },
    { ...examplePage(locale), key: "announcement", title: "Made-up news", body: [] },
  ];
  await page.goto("/en");
  await expect(heading(page)).toHaveText("Made-up welcome");
  await expect(page.getByRole("complementary", { name: s.announcement })).toContainText("Made-up news");
});

test("with nothing published, the home page has no empty parts and no link leads nowhere", async ({ page, site }) => {
  site.hasContent = false;
  site.courses = () => [];
  await page.goto("/en");
  await expect(heading(page)).toHaveText(en.brand.name);
  await expect(page.getByRole("main").getByRole("heading", { level: 2 })).toHaveCount(0);
  await expect(page.getByRole("link", { name: en.nav.about })).toHaveCount(0);
  await expect(page.getByRole("link", { name: s.policiesTitle })).toHaveCount(0);
  for (const [address, empty] of [
    ["tutors", s.noTutors],
    ["insights", s.noArticles],
    ["help", s.noFaqs],
    ["policies", s.noPolicies],
  ]) {
    await page.goto(`/en/${address}`);
    await expect(page.getByText(empty!)).toBeVisible();
  }
  await page.goto("/en/help");
  await expect(page.getByRole("link", { name: s.askSupportLink })).toHaveAttribute("href", "/en/student/tickets");
  await page.goto("/en/about");
  await expect(heading(page)).toHaveText(en.error.notFound.title);
  expect((await page.goto("/en/policies/nothing"))?.status()).toBe(404);
});

test("a published page joins the menu and the footer", async ({ page, site }) => {
  site.pages = (locale) => [examplePage(locale), { ...examplePage(locale), key: "refunds", title: "Made-up refunds" }];
  await page.goto("/en");
  await page.getByRole("navigation").getByRole("link", { name: en.nav.about }).click();
  await expect(heading(page)).toHaveText(examplePage("en").title);
  await page.getByRole("main").getByRole("link", { name: "See the courses" }).click();
  await expect(page).toHaveURL(/\/en\/courses$/);
  await page.getByRole("contentinfo").getByRole("link", { name: s.policiesTitle }).click();
  await expect(page.getByRole("main").getByRole("link")).toHaveText(["Made-up refunds"]);
  await page.getByRole("main").getByRole("link").click();
  await expect(page).toHaveURL(/\/en\/policies\/refunds$/);
  await expect(heading(page)).toHaveText("Made-up refunds");
});

for (const [locale, words] of [["en", en.site], ["zh-HK", zhHK.site]] as const) {
  test(`${locale} terms show the version that people accept, and other policies only their date`, async ({ page, site }) => {
    site.pages = (locale) => (["terms", "refunds"] as const).map((key) => ({ ...examplePage(locale), key, version: 3 }));
    const beforeDate = (text: string) => text.split("{date}")[0]!;
    await page.goto(`/${locale}/policies/terms`);
    await expect(page.getByText(beforeDate(words.updatedVersion).replace("{version}", "3"))).toBeVisible();
    await page.goto(`/${locale}/policies/refunds`);
    await expect(page.getByText(beforeDate(words.updated))).toBeVisible();
    await expect(page.getByText(beforeDate(words.updatedVersion).replace("{version}", "3"))).toHaveCount(0);
  });
}

test("the reviews move by themselves only while nobody needs them still", async ({ page, site }) => {
  await page.clock.install();
  site.reviews = reviews;
  await page.goto("/en");
  const carousel = page.getByRole("group", { name: en.reviews.region });
  const shown = carousel.getByRole("figure");
  await expect(shown).toContainText("One");
  await page.clock.runFor(8500);
  await expect(shown).toContainText("Two");
  await button(page, en.reviews.next).click();
  await expect(shown).toContainText("Three");
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.clock.runFor(20_000);
  await expect(shown).toContainText("Three");
  await button(page, en.reviews.play).click();
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.clock.runFor(8500);
  await expect(shown).toContainText("One");
  await button(page, "Show review 2").click();
  await expect(shown).toContainText("Two");
  await expect(shown.getByRole("blockquote")).toHaveAttribute("lang", "zh-HK");
  await expect(shown.getByRole("img", { name: "4 out of 5 stars" })).toBeVisible();
});

test("the reviews stay still with reduced motion", async ({ page, site }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  site.reviews = reviews;
  await page.goto("/en");
  await expect(page.getByRole("figure")).toContainText("One");
  await page.clock.runFor(20_000);
  await expect(page.getByRole("figure")).toContainText("One");
  await expect(button(page, en.reviews.pause)).toHaveCount(0);
});

test("a link to one question opens it, and a link to one tutor goes to them", async ({ page }) => {
  const { question } = exampleFaq("en");
  await page.goto(`/en/help#faq-${exampleIds.faq}`);
  await expect(page.getByRole("main").getByText("No.")).toBeVisible();
  await expect(page.locator("summary", { hasText: question })).toBeFocused();
  await page.goto(`/en/tutors#${exampleTutor("en").slug}`);
  await expect(page.getByRole("article")).toBeFocused();
});

for (const [locale, words] of [
  ["en", en],
  ["zh-HK", zhHK],
] as const) {
  test.describe(`on a small phone in ${locale}`, () => {
    test.use({ viewport: { width: 320, height: 640 } });
    for (const [address, text] of [
      ["", words.site.newest],
      ["/tutors", exampleTutor(locale).name],
      ["/insights", exampleArticle(locale).title],
      ["/insights/example-article", exampleArticle(locale).title],
      ["/help", exampleFaq(locale).question],
      ["/about", examplePage(locale).title],
    ] as const) {
      test(`${address || "/"} fits and is accessible`, async ({ page }) => {
        await page.goto(`/${locale}${address}`);
        await expect(page.getByRole("main").getByText(text, { exact: true })).toBeVisible();
        await expectFits(page);
        await expectAccessible(page);
      });
    }
  });
}
