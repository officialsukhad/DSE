import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { test } from "./support/site-test";

const skipLink = (page: Page) => page.getByRole("link", { name: "Skip to main content" });
const toChinese = (page: Page) => page.getByRole("link", { name: "繁體中文" });
const toEnglish = (page: Page) => page.getByRole("link", { name: "English" });

/** Checks the finished page. Contrast is lower part of the way through a fade. A cancelled fade is over too. */
async function expectAccessible(page: Page) {
  await page.evaluate(async () => {
    await Promise.allSettled(document.getAnimations().map(({ finished }) => finished));
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

test.describe("language of an address without one", () => {
  for (const [browser, expected] of [
    ["en-GB", "/en"],
    ["zh-HK", "/zh-HK"],
    ["zh-TW", "/zh-HK"],
    ["zh", "/zh-HK"],
    ["zh-CN,zh;q=0.9,en;q=0.8", "/zh-HK"],
    ["en-HK,en;q=0.9,zh-HK;q=0.8", "/en"],
    ["fr-FR", "/en"],
  ] as const) {
    test(`${browser} opens ${expected}`, async ({ request }) => {
      const response = await request.get("/", {
        headers: { "accept-language": browser },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(307);
      expect(new URL(response.headers().location!, "http://localhost").pathname).toBe(expected);
    });
  }

  test("a saved choice wins over the browser's language", async ({ page }) => {
    await page.goto("/en");
    await toChinese(page).click();
    await expect(page).toHaveURL(/\/zh-HK$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/zh-HK$/);
  });
});

test("changing language keeps the query, position in the page and focus", async ({ page }) => {
  await page.goto("/en?subject=maths&page=2#main");
  await toChinese(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/zh-HK\?subject=maths&page=2#main$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-HK");
  await expect(toEnglish(page)).toBeFocused();

  await page.goBack();
  await expect(page).toHaveURL(/\/en\?subject=maths&page=2#main$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.goForward();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-HK");
});

for (const [address, title] of [
  ["/en/no-such-page", "We can't find that page"],
  ["/zh-HK/no-such-page", /\p{Script=Han}/u],
] as const) {
  test(`${address} answers 404 inside the shell`, async ({ page }) => {
    const response = await page.goto(address);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", address.split("/")[1]!);
  });
}

test("the skip link is the first stop and moves to the content", async ({ page }) => {
  await page.goto("/en");
  await page.keyboard.press("Tab");
  await expect(skipLink(page)).toBeFocused();
  await expect(skipLink(page)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("opening a page moves focus to its content", async ({ page }) => {
  await page.goto("/en/no-such-page");
  await page.getByRole("link", { name: "DSE Celestial" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByRole("main")).toBeFocused();
});

test.describe("the menu on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 } });

  test("keeps focus inside, closes on Escape and returns to its button", async ({ page }) => {
    await page.goto("/en");
    const open = page.getByRole("button", { name: "Open menu" });
    await open.click();
    const menu = page.getByRole("dialog");
    await expect(menu).toBeVisible();
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press("Tab");
      expect(await menu.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(open).toBeFocused();
  });

  test("closes when a page is chosen", async ({ page }) => {
    await page.goto("/en/no-such-page");
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("main")).toBeFocused();
  });
});

for (const locale of ["en", "zh-HK"]) {
  test(`${locale} fits every width without moving`, async ({ page }) => {
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          document.documentElement.dataset.shift = String(
            Number(document.documentElement.dataset.shift ?? 0) + (entry as unknown as { value: number }).value,
          );
      }).observe({ type: "layout-shift", buffered: true });
    });
    for (const width of [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/${locale}`);
      const { scrollWidth, shift } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        shift: Number(document.documentElement.dataset.shift ?? 0),
      }));
      expect(scrollWidth, `width ${width}`).toBeLessThanOrEqual(width);
      expect(shift, `width ${width}`).toBeLessThan(0.1);
    }
  });

  test(`@a11y ${locale} pages have no accessibility violations`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    for (const address of [`/${locale}`, `/${locale}/no-such-page`]) {
      await page.goto(address);
      await expectAccessible(page);
    }
    await page.getByRole("banner").getByRole("button").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectAccessible(page);
  });
}

test("reduced motion stops the menu sliding", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/en");
  await page.getByRole("button", { name: "Open menu" }).click();
  const seconds = await page
    .getByRole("dialog")
    .evaluate((node) => parseFloat(getComputedStyle(node.parentElement!).transitionDuration));
  expect(seconds).toBeLessThan(0.01);
});
