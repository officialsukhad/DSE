import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { button, field, heading } from "./support/identity-pages";
import { goodCode, password } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const f = en.failedEmails;
const said = (page: Page, text: string) => page.getByRole("main").getByRole("status").filter({ hasText: text });

async function prove(page: Page) {
  await page.getByLabel(en.identity.currentPassword, { exact: true }).fill(password);
  await page.keyboard.press("Enter");
  await field(page, en.identity.secondStepCode).fill(goodCode);
  await page.keyboard.press("Enter");
}

test("an email that failed is sent again with a reason and a password", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin");
  await page.getByRole("link", { name: en.nav.notifications }).click();
  await expect(heading(page)).toHaveText(f.title);
  await page.getByRole("button", { name: /^Send again: / }).click();
  await button(page, f.retry).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  expect(site.requestsTo(`POST /failed-emails/${site.failedEmails[0]!.id}/retry`)).toHaveLength(0);
  await field(page, f.note).fill("The email company was down.");
  site.refuseNext(`POST /failed-emails/${site.failedEmails[0]!.id}/retry`, "PROVIDER_UNAVAILABLE");
  await button(page, f.retry).click();
  await expect(page.getByRole("alert").filter({ hasText: en.error.providerUnavailable.title })).toBeVisible();
  await expect(field(page, f.note)).toHaveValue("The email company was down.");
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await button(page, f.retry).click();
  await prove(page);
  await expect(said(page, f.retried)).toBeVisible();
  await expect(page.getByText(f.none)).toBeVisible();
});

test("the failed emails are refused to others, and work in Chinese on a phone", async ({ page, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  signedInAs("admin");
  await page.goto("/zh-HK/admin/notifications");
  await expect(page.getByRole("button", { name: /^再次寄出：/ })).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);

  signedInAs("support");
  await page.goto("/en/admin/notifications");
  await expect(page.getByRole("button", { name: /^Send again/ })).toHaveCount(0);
});

test("settings, My Courses and the Help Centre lead to pages that exist", async ({ page, site, signedInAs }) => {
  signedInAs("tutor", "support");
  await page.goto("/en/tutor/settings");
  await expect(page.getByRole("link", { name: en.account.securityTitle })).toHaveAttribute("href", "/en/account/security");
  await page.goto("/en/tutor/my-courses");
  await expect(page.getByText(en.teaching.noCourses)).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: en.teaching.startCourse })).toHaveAttribute("href", "/en/tutor/course-builder");
  await expectAccessible(page);
  await page.goto("/en/support-desk/help");
  await page.getByRole("searchbox", { name: en.helpChat.search }).fill("no such words");
  await expect(page.getByText(en.helpChat.noMatch)).toBeVisible();
  await expectAccessible(page);
  await page.setViewportSize({ width: 320, height: 740 });
  for (const path of ["tutor/settings", "tutor/my-courses", "support-desk/help"]) {
    await page.goto(`/zh-HK/${path}`);
    await expect(heading(page)).toBeVisible();
    await expectFits(page);
    await expectAccessible(page);
  }
  expect(site.requestsTo("GET /managed-courses")[0]!.query.get("view")).toBe("own");
});
