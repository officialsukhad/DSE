import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { galleryOrigin } from "../playwright.config";

const open = (page: Page, lang = "en") => page.goto(`${galleryOrigin}/?lang=${lang}`);
const submit = (page: Page) => page.getByRole("button", { name: "Submit" });
const required = "Fill in this field";

test("a rejected form moves to its first error, explains each one and keeps what was typed", async ({ page }) => {
  await open(page);
  const name = page.getByRole("textbox", { name: "Students" });
  const notes = page.getByRole("textbox", { name: "Digital Notes (Optional)" });
  await notes.fill("第一課 notes");
  await submit(page).click();

  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(`No records yet ${required}`);
  await expect(page.getByText(required)).toHaveCount(3);
  await expect(notes).toHaveValue("第一課 notes");

  await page.keyboard.type("Ka Yan");
  await expect(page.getByText(required)).toHaveCount(2);
  await expect(name).toHaveValue("Ka Yan");

  await submit(page).click();
  await expect(page.getByRole("button", { name: /Courses/ })).toBeFocused();
});

test("the whole form works by keyboard", async ({ page }) => {
  await open(page);
  await page.getByRole("textbox", { name: "Students" }).focus();
  await page.keyboard.type("Ka Yan");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const select = page.getByRole("button", { name: /Courses/ });
  await expect(select).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("f");
  await page.keyboard.press("Enter");
  await expect(select).toHaveText("Flashcards");
  await expect(select).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(page.getByRole("checkbox")).toBeChecked();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sent")).toHaveText(
    JSON.stringify({ name: "Ka Yan", notes: "", subject: "flashcards", terms: "yes" }),
  );
});

for (const lang of ["en", "zh-HK"]) {
  test(`@a11y a form with errors passes axe and fits 320 px in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, lang);
    await page.locator("[type=submit]").click();
    await expect(page.locator("[data-invalid] [slot=errorMessage]")).toHaveCount(3);
    const violations = async () => (await new AxeBuilder({ page }).include("form").analyze()).violations;
    expect(await violations()).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await page.locator("form [aria-haspopup=listbox]").click();
    await expect(page.getByRole("listbox")).toBeVisible();
    const box = (await page.getByRole("listbox").boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect((await new AxeBuilder({ page }).include("[role=listbox]").analyze()).violations).toEqual([]);
  });
}
