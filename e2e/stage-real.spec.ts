import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { waitForCode } from "../tests/support/simulated-messages";
import { button, choose, field, heading, m } from "./support/identity-pages";
import { password } from "./support/identity-server";
import {
  appCode,
  codesTo,
  forgetAttempts,
  hasRealServer,
  inNewBrowser,
  international,
  messages,
  newEmail,
  newPhone,
  newSuperAdmin,
} from "./support/real-server";

// The whole of S02 in one story, against the real server. The other files test each part in English.
test.skip(!hasRealServer || !process.env.ADMIN_DATABASE_URL, "needs the local database and its administrator");
test.beforeAll(forgetAttempts);

const z = zhHK.identity;
/** The form above the list also names the email, once it has given access. */
const card = (page: Page, email: string) =>
  page.getByRole("region").filter({ hasText: email }).filter({ hasNotText: zhHK.staff.giveAccess }).filter({ hasNotText: en.staff.giveAccess });

async function typeDetails(page: Page, phone: string) {
  await field(page, z.firstName).fill("大文");
  await field(page, z.lastName).fill("陳");
  await field(page, z.phone).fill(phone);
}

test("in Chinese, a student registers, becomes staff, uses the new access and loses it", async ({
  page,
  browser,
  baseURL,
}) => {
  const person = { email: newEmail(), phone: newPhone() };
  await page.goto("/zh-HK/register");
  await typeDetails(page, person.phone);
  await choose(page, z.nameOrder, z.lastNameFirst);
  await field(page, z.email).fill(person.email);
  await page.getByLabel(z.password, { exact: true }).fill(password);
  await page.getByText(z.acceptTerms).click();
  await button(page, z.registerAction).click();
  await field(page, z.code).fill(await waitForCode(messages, person.email));
  await button(page, z.confirmCode).click();
  await button(page, z.sendCode).click();
  await field(page, z.code).fill(await waitForCode(messages, international(person.phone)));
  await button(page, z.confirmCode).click();
  await expect(page).toHaveURL(/\/zh-HK\/student$/);
  await expect(heading(page)).toHaveText(zhHK.workspace.student);
  await page.goto("/zh-HK/admin/staff");
  await expect(heading(page)).toHaveText(zhHK.error.forbidden.title);

  const adminPage = await inNewBrowser(browser, baseURL!);
  await newSuperAdmin(adminPage);
  await adminPage.goto("/zh-HK/admin/staff");
  await button(adminPage, zhHK.staff.invite).click();
  await field(adminPage, z.email).fill(person.email);
  await adminPage.getByText(zhHK.workspace.content, { exact: true }).click();
  await field(adminPage, zhHK.staff.reason).fill("新職員");
  await button(adminPage, zhHK.staff.send).click();
  await button(adminPage, zhHK.staff.confirmExisting).click();
  await expect(card(adminPage, person.email)).toContainText(zhHK.workspace.content);

  // The first staff access ends every session, and asks for an authenticator app.
  await page.goto("/zh-HK/content");
  await expect(page).toHaveURL(/\/zh-HK\/sign-in\?next=/);
  await field(page, z.email).fill(person.email);
  await page.getByLabel(z.password, { exact: true }).fill(password);
  await page.getByRole("main").getByRole("button", { name: zhHK.action.signIn }).click();
  await expect(heading(page)).toHaveText(z.setUpSecondStepTitle);
  const after = codesTo(person.email);
  await button(page, z.sendCode).click();
  await field(page, z.code).fill(await waitForCode(messages, person.email, { after }));
  await button(page, z.confirmCode).click();
  const link = page.getByRole("link", { name: z.setUpOpenApp });
  const key = new URL((await link.getAttribute("href"))!).searchParams.get("secret")!;
  await field(page, z.appCode).fill(appCode(key));
  await button(page, z.confirmCode).click();
  await button(page, z.backupCodesSaved).click();
  await typeDetails(page, person.phone);
  await button(page, z.continue).click();
  await expect(page).toHaveURL(/\/zh-HK\/content$/);
  await button(page, zhHK.workspacePage.switch).click();
  await page.getByRole("menuitem", { name: zhHK.workspace.student }).click();
  await expect(page).toHaveURL(/\/zh-HK\/student$/);

  await card(adminPage, person.email).getByRole("button").click();
  await field(adminPage, zhHK.staff.reason).fill("離職");
  await button(adminPage, zhHK.staff.removeAll).click();
  await expect(adminPage.getByText(zhHK.staff.removed)).toBeFocused();
  await page.goto("/zh-HK/content");
  await expect(heading(page)).toHaveText(zhHK.error.forbidden.title);
  await page.goto("/zh-HK/student");
  await expect(heading(page)).toHaveText(zhHK.workspace.student);
  await adminPage.context().close();
});

test("a Super admin who is removed while filling in the form gives nobody access", async ({ page, browser, baseURL }) => {
  const other = await inNewBrowser(browser, baseURL!);
  const [first, second] = [await newSuperAdmin(page), await newSuperAdmin(other)];
  const email = newEmail();
  await button(other, en.staff.invite).click();
  await field(other, m.email).fill(email);
  await other.getByText(en.workspace.finance, { exact: true }).click();
  await field(other, en.staff.reason).fill("Hired");

  await page.reload();
  // Neither can change their own access, so there is always one left.
  await expect(card(page, first.email).getByRole("button")).toHaveCount(0);
  await card(page, second.email).getByRole("button").click();
  await field(page, en.staff.reason).fill("Left");
  await button(page, en.staff.removeAll).click();
  await expect(page.getByText(en.staff.removed)).toBeFocused();

  await button(other, en.staff.send).click();
  await expect(heading(other)).toHaveText(en.error.forbidden.title);
  await page.reload();
  await expect(card(page, email)).toHaveCount(0);
  await other.context().close();
});
