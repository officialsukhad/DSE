import { expect } from "@playwright/test";
import { test } from "./support/site-test";

test("the built app opens in both languages on a small phone without errors", async ({ page, site }) => {
  // As on the first day, before anything is published.
  site.hasContent = false;
  site.courses = () => [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // The browser itself notes that these two are not published.
    if (/\/pages\/(home|announcement)\?/.test(message.location().url)) return;
    if (message.type() === "error") errors.push(message.text());
  });

  await page.setViewportSize({ width: 320, height: 640 });
  for (const [address, tagline] of [
    ["/zh-HK", /\p{Script=Han}/u],
    ["/en", "Learning for the HKDSE"],
  ] as const) {
    const response = await page.goto(address);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "DSE Celestial" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("paragraph")).toHaveText(tagline);
  }

  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
  const primary = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--color-primary"),
  );
  expect(primary).toBe("#993553");
  expect(errors).toEqual([]);
});
