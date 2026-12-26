import { expect, test } from "@playwright/test";

test("the built app opens in both languages on a small phone without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.setViewportSize({ width: 320, height: 640 });
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "DSE Celestial" })).toBeVisible();
  await expect(page.locator("p:lang(en)")).toHaveText("Learning for the HKDSE");
  await expect(page.locator("p:lang(zh-HK)")).toHaveText(/\p{Script=Han}/u);

  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(320);
  const primary = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--color-primary"),
  );
  expect(primary).toBe("#993553");
  expect(errors).toEqual([]);
});
