import { expect, test } from "@playwright/test";

test("the built app opens in both languages on a small phone without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  // This test has no database, and a refused request would count as an error.
  await page.route("**/api/v1/viewer", (route) => route.fulfill({ json: { viewer: null } }));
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
