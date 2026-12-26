import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { exampleCourses, exampleIds } from "../tests/support/catalogue-examples";
import { button, choose, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const c = en.catalogue;
const [algebra, cells, essay] = exampleCourses("en");
const titles = (page: Page) => page.getByRole("main").getByRole("article").getByRole("heading");
const heart = (page: Page, title = algebra!.title) => button(page, en.course.save.replace("{title}", title));
const searchField = (page: Page) => page.getByRole("searchbox", { name: c.searchCourses });

test("filters stand in the address, and survive a reload, going back and the other language", async ({ page, site }) => {
  await page.goto("/en/courses");
  await expect(titles(page)).toHaveText([algebra!.title, cells!.title, essay!.title]);
  await expect(page.getByText("3 courses shown")).toBeVisible();

  await choose(page, c.subject, "Biology");
  await expect(titles(page)).toHaveText([cells!.title]);
  await expect(page).toHaveURL(/\/en\/courses\?subject=biology$/);
  await page.reload();
  await expect(titles(page)).toHaveText([cells!.title]);
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(titles(page)).toHaveText([exampleCourses("zh-HK")[1]!.title]);
  await expect(page).toHaveURL(/\/zh-HK\/courses\?subject=biology$/);
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/courses$/);
  await expect(titles(page)).toHaveCount(3);

  await choose(page, c.sort, c.priceHighest);
  await expect(titles(page)).toHaveText([essay!.title, algebra!.title, cells!.title]);
  await page.getByText(c.moreFilters).click();
  await page.getByRole("textbox", { name: c.highestPrice }).fill("700");
  await expect(titles(page)).toHaveText([algebra!.title, cells!.title]);
  await expect(page).toHaveURL(/maxCents=70000&sort=priceHighest$/);
  await choose(page, c.form, en.course.form.s4);
  await expect(page.getByText(en.state.noResultsTitle)).toBeVisible();
  await button(page, en.action.clearFilters).click();
  await expect(titles(page)).toHaveCount(3);
  await expect(page).toHaveURL(/\/en\/courses$/);
  await expect(searchField(page)).toBeFocused();
  expect(site.requestsTo("GET /courses").every(({ query }) => query.get("locale") !== null)).toBe(true);
});

test("a filter that means nothing is left out, not refused", async ({ page, site }) => {
  await page.goto("/en/courses?subject=Not!a!subject&form=s9&minCents=abc&sort=best&tutor=example-tutor");
  await expect(titles(page)).toHaveText([algebra!.title, essay!.title]);
  expect(Object.fromEntries(site.requestsTo("GET /courses")[0]!.query)).toEqual({ locale: "en", tutor: "example-tutor" });
});

test("an old search never replaces a newer one, and Chinese is searched only once it is composed", async ({ page, site, context }) => {
  await page.goto("/en/courses");
  await expect(titles(page)).toHaveCount(3);
  const release = site.hold("/courses?locale=en&q=algebra");
  await searchField(page).fill("algebra");
  await expect.poll(() => site.requestsTo("GET /courses").length).toBe(2);
  await searchField(page).fill("cells");
  await expect(titles(page)).toHaveText([cells!.title]);
  release();
  await page.waitForTimeout(200);
  await expect(titles(page)).toHaveText([cells!.title]);
  await expect(searchField(page)).toHaveValue("cells");

  await searchField(page).fill("");
  await expect(titles(page)).toHaveCount(3);
  const before = site.requestsTo("GET /courses").length;
  const cdp = await context.newCDPSession(page);
  for (const text of ["d", "da", "dai"]) await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await page.waitForTimeout(500);
  expect(site.requestsTo("GET /courses")).toHaveLength(before);
  await cdp.send("Input.insertText", { text: "代數" });
  await expect(titles(page)).toHaveText([algebra!.title]);
  expect(site.requestsTo("GET /courses").slice(before).map(({ query }) => query.get("q"))).toEqual(["代數"]);
});

test("more courses follow the last one, and the keyboard continues there", async ({ page, site }) => {
  const many = (locale: "en" | "zh-HK") =>
    Array.from({ length: 25 }, (_, index) => ({
      ...exampleCourses(locale)[0]!,
      id: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`,
      slug: `example-${index}`,
      title: `Example ${index}`,
    }));
  site.courses = many;
  await page.goto("/en/courses");
  await expect(titles(page)).toHaveCount(20);
  await button(page, c.showMore).click();
  await expect(titles(page)).toHaveCount(25);
  await expect(page.getByRole("link", { name: "Example 20" })).toBeFocused();
  await expect(button(page, c.showMore)).toHaveCount(0);
});

test("a failed list says so and can be asked for again", async ({ page, site }) => {
  site.refuseNext("GET /courses", "PROVIDER_UNAVAILABLE");
  await page.goto("/en/courses");
  await expect(page.getByRole("main").getByText(en.error.providerUnavailable.title)).toBeVisible();
  await button(page, en.action.tryAgain).click();
  await expect(titles(page)).toHaveCount(3);
});

test("notes and mock tests are the courses of that type", async ({ page, site }) => {
  await page.goto("/en/notes?type=crashCourse");
  await expect(heading(page)).toHaveText(en.nav.digitalNotes);
  await expect(page.getByText(c.noneYetTitle)).toBeVisible();
  await page.goto("/en/mock-tests");
  await expect(heading(page)).toHaveText(en.nav.mockTests);
  await expect.poll(() => site.requestsTo("GET /courses").map(({ query }) => query.get("type"))).toEqual(["digitalNotes", "mockExamSeries"]);
});

test.describe("the heart", () => {
  test("sends a visitor to sign in and back", async ({ page, site }) => {
    await page.goto("/en/courses?subject=mathematics");
    await heart(page).click();
    await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Fen%2Fcourses%3Fsubject%3Dmathematics$/);
    expect(site.saved.wishlist.size).toBe(0);
  });

  test("fills at once, and the last of several quick presses counts", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    const release = site.hold(`/wishlist/${exampleIds.algebra}`);
    await page.goto("/en/courses");
    await expect(heart(page)).toBeEnabled();
    await heart(page).click();
    await expect(heart(page)).toHaveAttribute("aria-pressed", "true");
    await heart(page).click();
    await expect(heart(page)).toHaveAttribute("aria-pressed", "false");
    await heart(page).click();
    release();
    await expect.poll(() => site.saved.wishlist.has(exampleIds.algebra)).toBe(true);
    await expect(heart(page)).toHaveAttribute("aria-pressed", "true");
    await page.goto("/en/student/wishlist");
    await expect(titles(page)).toHaveText([algebra!.title]);
    await heart(page).click();
    await expect.poll(() => site.saved.wishlist.size).toBe(0);
    await page.reload();
    await expect(page.getByText(en.wishlist.emptyTitle)).toBeVisible();
  });

  test("empties again when the server refuses, and says why", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    await page.goto("/en/courses");
    site.refuseNext(`PUT /wishlist/${exampleIds.algebra}`, "ACTION_FORBIDDEN");
    await heart(page).click();
    await expect(page.getByRole("alert").filter({ hasText: en.course.listFull })).toBeVisible();
    await expect(heart(page)).toHaveAttribute("aria-pressed", "false");
    await button(page, en.action.close).click();
    await expect(page.getByText(en.course.listFull)).toHaveCount(0);

    // The reply was lost, but the course was saved. The heart shows what is true.
    site.loseNext(`PUT /wishlist/${exampleIds.algebra}`);
    await heart(page).click();
    await expect.poll(() => site.requestsTo("GET /saved-courses").length).toBeGreaterThan(1);
    await expect(heart(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(en.course.listFull)).toHaveCount(0);
  });

  test("is left out for staff", async ({ page, signedInAs }) => {
    signedInAs("tutor");
    await page.goto("/en/courses");
    await expect(titles(page)).toHaveCount(3);
    await expect(heart(page)).toHaveCount(0);
  });

  test("does not move with reduced motion", async ({ page, signedInAs }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    signedInAs("student");
    await page.goto("/en/courses");
    await heart(page).click();
    await expect(heart(page)).toHaveAttribute("aria-pressed", "true");
    expect(await heart(page).evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
  });
});

test("up to three courses are compared, and the page can be shared", async ({ page }) => {
  await page.goto("/en/courses");
  const compare = (title: string) => page.getByText(`${en.course.compare} ${title}`);
  await compare(algebra!.title).click();
  await expect(page.getByText("Choose up to 3 courses to compare.")).toBeVisible();
  await compare(cells!.title).click();
  await page.getByRole("link", { name: "Compare 2 courses" }).click();
  await expect(page).toHaveURL(/\/en\/compare\?courses=example-algebra-s6,example-cells$/);
  await expect(page.getByRole("columnheader")).toHaveCount(3);
  await expect(page.getByRole("row", { name: /^Price/ })).toContainText("HK$480.50");
  await button(page, `Remove ${algebra!.title}`).click();
  await expect(page.getByRole("columnheader")).toHaveCount(2);
  await expect(page).toHaveURL(/courses=example-cells$/);

  await page.goto("/en/compare?courses=example-cells,not-there,../admin");
  await expect(page.getByText(en.compare.gone)).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveCount(2);
  await page.goto("/en/compare");
  await expect(page.getByText(en.compare.emptyTitle)).toBeVisible();
});

for (const [locale, words] of [
  ["en", en],
  ["zh-HK", zhHK],
] as const) {
  test(`a course page in ${locale} says what it gives, never offers to buy, and has a waitlist`, async ({ page, site, signedInAs }) => {
    signedInAs("student");
    const [course] = exampleCourses(locale);
    await page.goto(`/${locale}/courses/${course!.slug}`);
    await expect(heading(page)).toHaveText(course!.title);
    const main = page.getByRole("main");
    await expect(main).toContainText("HK$630");
    await expect(main).toContainText(words.coursePage.noOpenYet);
    await expect(main.getByRole("heading", { name: words.coursePage.outline })).toBeVisible();
    // 02:00 in UTC is 10 in the morning in Hong Kong, wherever the browser is.
    await expect(main).toContainText(locale === "en" ? "6 Mar 2027, 10:00 am" : "上午10:00");
    // Levels that an academic reviewer has approved.
    await expect(main).toContainText("5**");
    await expect(titles(page).filter({ hasText: exampleCourses(locale)[1]!.title })).toBeVisible();

    await button(page, words.coursePage.joinWaitlist).click();
    await expect(page.getByText(words.coursePage.onWaitlist)).toBeVisible();
    expect(site.saved.waitlist.has(exampleIds.algebra)).toBe(true);
    site.refuseNext(`DELETE /waitlist/${exampleIds.algebra}`, "PROVIDER_UNAVAILABLE");
    await button(page, words.coursePage.leaveWaitlist).click();
    await expect(page.getByRole("alert").filter({ hasText: words.coursePage.waitlistFailed })).toBeVisible();
    await expect(page.getByText(words.coursePage.onWaitlist)).toBeVisible();
    await expectAccessible(page);
  });
}

test("a course that is gone says so, and is not kept among those viewed", async ({ page, site }) => {
  await page.goto("/en/courses/example-cells");
  await expect(heading(page)).toHaveText(cells!.title);
  await page.goto("/en/courses");
  await expect(page.getByRole("heading", { name: c.recentTitle })).toBeVisible();
  site.courses = (locale) => exampleCourses(locale).filter(({ slug }) => slug !== "example-cells");
  await page.goto("/en/courses/example-cells");
  await expect(heading(page)).toHaveText(en.coursePage.goneTitle);
  await page.goto("/en/courses");
  await expect(titles(page)).toHaveCount(2);
  await expect(page.getByRole("heading", { name: c.recentTitle })).toHaveCount(0);
  expect((await page.goto("/en/courses/Not_an_address"))?.status()).toBe(404);
});

test.describe("the header search", () => {
  const open = (page: Page) => button(page, en.search.open);
  const field = (page: Page) => page.getByRole("banner").getByRole("searchbox");

  test("opens, finds, closes and keeps the words, by keyboard alone", async ({ page }) => {
    await page.goto("/en/tutors");
    await expect(heading(page)).toBeVisible();
    const height = await page.getByRole("banner").evaluate((element) => element.clientHeight);
    await open(page).focus();
    await page.keyboard.press("Enter");
    await expect(field(page)).toBeFocused();
    expect(await page.getByRole("banner").evaluate((element) => element.clientHeight)).toBe(height);
    await page.keyboard.type("example");
    await expect(page.getByText("4 results")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(open(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(field(page)).toHaveValue("example");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/en\/search\?q=example$/);
    await expect(heading(page)).toHaveText("Search results for “example”");
    await expect(titles(page)).toHaveCount(3);

    await open(page).click();
    await field(page).fill("");
    await button(page, "example").click();
    await expect(field(page)).toHaveValue("example");
    await page.getByRole("banner").getByRole("link", { name: "An example article" }).click();
    await expect(heading(page)).toHaveText("An example article");
    await expect(field(page)).toHaveCount(0);
  });

  test("says when nothing is found, when it fails and when it is asked too often", async ({ page, site }) => {
    await page.goto("/en/tutors");
    await open(page).click();
    await field(page).fill("nothing like it");
    await expect(page.getByText(en.search.none.replace("{query}", "nothing like it"))).toBeVisible();
    site.refuseNext("GET /search", "RATE_LIMITED", { retryAfterSeconds: 30 });
    await field(page).fill("algebra");
    await expect(page.getByText(en.search.tooMany)).toBeVisible();
    site.refuseNext("GET /search", "INTERNAL");
    await field(page).fill("algebr");
    await expect(page.getByText(en.search.failed)).toBeVisible();
    await page.getByRole("main").click();
    await expect(field(page)).toHaveCount(0);
  });
});

test.describe("on a small phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const [locale, address] of [
    ["en", "/courses"],
    ["zh-HK", "/courses"],
    ["en", "/courses/example-algebra-s6"],
    ["en", "/compare?courses=example-algebra-s6,example-cells"],
    ["zh-HK", "/search?q=示例"],
  ] as const) {
    test(`/${locale}${address} fits and is accessible`, async ({ page }) => {
      await page.goto(`/${locale}${address}`);
      await expect(page.getByRole("main")).toContainText("HK$");
      await expectFits(page);
      await expectAccessible(page);
    });
  }
});
