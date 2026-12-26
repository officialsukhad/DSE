import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { galleryOrigin } from "../playwright.config";

const open = (page: Page, lang = "en") => page.goto(`${galleryOrigin}/?lang=${lang}`);

/** Turns the switch, then holds its knob part of the way through the journey. */
const widthInTravel = (knob: Locator) =>
  knob.evaluate(async (element) => {
    // An earlier journey may still be running, and reversing it gives a shorter one.
    for (const animation of element.getAnimations()) animation.finish();
    element.closest("label")!.querySelector("input")!.click();
    await new Promise(requestAnimationFrame);
    const animations = element.getAnimations();
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = 80;
    }
    const { width } = element.getBoundingClientRect();
    for (const animation of animations) animation.finish();
    return width;
  });

test("the switch works by keyboard, stretches in travel and lands round", async ({ page }) => {
  await open(page);
  const control = page.getByRole("switch", { name: "Notifications" });
  const knob = page.locator("label:has([role=switch]) span span");
  await expect(control).not.toBeChecked();
  await control.focus();

  await page.keyboard.press("Space");
  await expect(control).toBeChecked();
  expect(await widthInTravel(knob)).toBeGreaterThan(20);
  await expect(control).not.toBeChecked();
  expect(await knob.boundingBox()).toMatchObject({ width: 18, height: 18 });
});

test("tabs move with the arrow keys, skip disabled tabs, and the pill follows", async ({ page }) => {
  await open(page);
  const tab = (name: string) => page.getByRole("tab", { name });
  const pill = page.locator("[role=tablist]").locator("xpath=preceding-sibling::span");
  const expectPillOn = async (name: string) => {
    const box = await tab(name).boundingBox();
    await expect
      .poll(async () => {
        const at = await pill.boundingBox();
        return Math.abs(at!.x - box!.x) + Math.abs(at!.width - box!.width);
      })
      .toBeLessThan(1);
  };

  await expectPillOn("Assignments");
  await tab("Assignments").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(tab("Performance")).toBeFocused();
  await expect(tab("Performance")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveText("Loading");
  await expectPillOn("Performance");

  await page.keyboard.press("Home");
  await expectPillOn("Assignments");
  await page.addStyleTag({ content: ":root { --text-sm: 1.25rem }" });
  await expectPillOn("Assignments");
});

test("the menu opens by keyboard, returns focus on Escape and skips disabled items", async ({ page }) => {
  await open(page);
  const trigger = page.getByTestId("menu-start");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Help Centre" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(page.getByTestId("chosen")).toHaveText("edit");

  await trigger.click();
  await page.mouse.click(5, 5);
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("a menu near the edge of a small phone stays on the screen and grows from its button", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page);
  const trigger = page.getByTestId("menu-end");
  await trigger.click();
  const popover = page.getByRole("menu").locator("xpath=..");
  await expect(popover).toHaveCSS("opacity", "1");
  const box = (await popover.boundingBox())!;
  const from = (await trigger.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  const originX = await popover.evaluate((element) => parseFloat(getComputedStyle(element).transformOrigin));
  expect(box.x + originX).toBeGreaterThanOrEqual(from.x);
  expect(box.x + originX).toBeLessThanOrEqual(from.x + from.width);
});

test("loading is announced, holds its space and always ends in a clear state", async ({ page }) => {
  await page.clock.install();
  await open(page);
  const section = page.getByTestId("loading");
  await expect(section.getByRole("status").first()).toHaveText("Loading content");
  const height = (await section.boundingBox())!.height;

  await expect(section.getByText("This is taking longer than usual.")).toHaveCount(0);
  await page.clock.runFor(10_000);
  await expect(section.getByText("This is taking longer than usual.")).toBeVisible();

  await page.getByRole("button", { name: "show content" }).click();
  await expect(page.getByTestId("content")).toBeVisible();
  await expect(section.locator("[aria-busy=true]")).toHaveCount(0);
  expect((await section.boundingBox())!.height).toBe(height);

  await page.getByRole("button", { name: "show empty" }).click();
  await expect(section.getByText("No results found")).toBeVisible();
  await expect(section.getByRole("alert")).toHaveCount(0);

  await page.getByRole("button", { name: "show error" }).click();
  await expect(section.getByRole("alert")).toContainText("This took too long");
  await section.getByRole("button", { name: "Try again" }).click();
  await expect(section.locator("[aria-busy=true]")).toHaveCount(1);
});

test("nothing moves when reduced motion is on", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const knob = page.locator("label:has([role=switch]) span span");
  expect(await widthInTravel(knob)).toBe(18);
  await expect(page.getByRole("switch")).toBeChecked();

  await page.getByRole("tab", { name: "Performance" }).click();
  await page.getByRole("button", { name: "show content" }).click();
  await expect(page.getByTestId("content")).toBeVisible();
  const running = await page.evaluate(
    () => document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().duration !== 0).length,
  );
  expect(running).toBe(0);
});

for (const lang of ["en", "zh-HK"]) {
  test(`@a11y controls pass axe and fit 320 px in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, lang);
    const scan = async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
    };

    for (const state of ["content", "empty", "error"]) {
      await scan();
      await page.getByRole("button", { name: `show ${state}` }).click();
    }
    await scan();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await page.getByTestId("menu-start").click();
    await expect(page.getByRole("menu")).toBeVisible();
    await scan();
  });
}
