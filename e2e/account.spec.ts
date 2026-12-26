import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { currentMarketingWording } from "../src/contracts/marketing-wording";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import {
  alert,
  button,
  defaultEmail as email,
  enterCode,
  field,
  heading,
  m,
  signIn,
} from "./support/identity-pages";
import { backupCode, commonPassword, goodCode, IdentityServer, password } from "./support/identity-server";
import { expectAccessible } from "./support/site-test";

const a = en.account;
const newPassword = "other made-up words for testing";

const test = base.extend<{ server: IdentityServer }>({
  server: async ({ context }, provide) => {
    const server = new IdentityServer();
    await server.attach(context);
    await provide(server);
  },
});

/** Signs in, ending at the page it wanted. */
async function openSignedIn(page: Page, address: string, change: Parameters<typeof signIn>[1] = {}) {
  await page.goto(address);
  await signIn(page, change);
  await expect(page).toHaveURL(new RegExp(`${address}$`));
}

async function inSecondBrowser(browser: Browser, baseURL: string, server: IdentityServer) {
  const context: BrowserContext = await browser.newContext({ baseURL });
  await server.attach(context);
  return context.newPage();
}

const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const passwordField = (page: Page, name: string) => page.getByLabel(name, { exact: true });

test("recovery sets a new password, ends every session, and looks the same for an unknown email", async ({
  page,
  server,
  browser,
  baseURL,
}) => {
  server.addAccount({ email });
  const lost = await inSecondBrowser(browser, baseURL!, server);
  await openSignedIn(lost, "/en/account");

  const seen: string[] = [];
  for (const typed of ["nobody@example.invalid", email]) {
    await page.goto("/en/sign-in");
    await page.getByRole("link", { name: m.recoverLink }).click();
    await expect(heading(page)).toHaveText(m.recoverTitle);
    await field(page, m.email).fill(typed);
    await button(page, m.sendCode).click();
    await expect(heading(page)).toHaveText(m.emailCodeTitle);
    await field(page, m.code).fill("111111");
    await passwordField(page, m.newPassword).fill(newPassword);
    await button(page, m.savePassword).click();
    await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
    const text = await page.getByRole("main").innerText();
    seen.push(text.replaceAll(typed, "EMAIL").replace(/\d+ (more minutes?|seconds?)/g, "N"));
  }
  expect(seen[0]).toBe(seen[1]);

  await field(page, m.code).fill(goodCode);
  await button(page, m.savePassword).click();
  await expect(heading(page)).toHaveText(m.recoverDoneTitle);
  await expect(heading(page)).toBeFocused();
  await lost.reload();
  await expect(lost).toHaveURL(/\/en\/sign-in\?next=/);
  await lost.context().close();

  await page.getByRole("main").getByRole("link", { name: en.action.signIn }).click();
  await signIn(page);
  await expect(alert(page)).toContainText(en.error.signInFailed.title);
  await signIn(page, { password: newPassword });
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("a new password is checked before it is sent, and a lost reply suggests signing in", async ({ page, server }) => {
  server.addAccount({ email });
  await page.goto("/en/recover");
  await button(page, m.sendCode).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, m.email).fill("not an email");
  await button(page, m.sendCode).click();
  await expect(page.getByText(en.form.invalidFormat)).toBeVisible();
  await field(page, m.email).fill(` ${email} `);
  await button(page, m.sendCode).click();
  await field(page, m.code).fill(goodCode);
  await passwordField(page, m.newPassword).fill("short");
  await button(page, m.savePassword).click();
  await expect(page.getByText("Enter at least 15 characters")).toBeVisible();
  expect(server.requestsTo("/auth/recovery/confirm")).toHaveLength(0);
  await passwordField(page, m.newPassword).fill(newPassword);
  server.next.set("/auth/recovery/confirm", "lost");
  await button(page, m.savePassword).click();
  await expect(page.getByText(m.mayBeRecovered)).toBeVisible();
});

test("recovery that is switched off says so before the form", async ({ page, server }) => {
  server.isRecoveryOpen = false;
  await page.goto("/en/recover");
  await expect(page.getByText(m.recoveryClosed)).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
});

test("an invited person sets a first password, a second step and accepts terms", async ({ page, server }) => {
  server.addAccount({
    email,
    password: null,
    isStaff: true,
    isEmailVerified: false,
    hasAcceptedTerms: false,
    firstName: null,
    lastName: null,
    phone: null,
  });
  await page.goto("/en/recover");
  await field(page, m.email).fill(email);
  await button(page, m.sendCode).click();
  await field(page, m.code).fill(goodCode);
  await passwordField(page, m.newPassword).fill(newPassword);
  await button(page, m.savePassword).click();
  await page.getByRole("main").getByRole("link", { name: en.action.signIn }).click();
  await signIn(page, { password: newPassword });

  // The key comes only after the emailed code, so a stolen password is not enough.
  await expect(heading(page)).toHaveText(m.setUpSecondStepTitle);
  await expect(page.getByText("MADE UPKE YFOR TEST")).toHaveCount(0);
  await button(page, m.sendCode).click();
  await enterCode(page, "111111");
  await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
  await enterCode(page);
  await expect(page.getByText("MADE UPKE YFOR TEST")).toBeVisible();
  await expect(page.getByRole("link", { name: m.setUpOpenApp })).toHaveAttribute("href", /DSE%20Celestial:s.*secret=MADEUPKEYFORTEST/);
  await field(page, m.appCode).fill("111111");
  await button(page, m.confirmCode).click();
  await expect(page.getByText(m.secondStepWrong)).toBeVisible();
  await field(page, m.appCode).fill(goodCode);
  await button(page, m.confirmCode).click();

  // Looking at another tab reads the viewer again. The codes must stay, because they are shown only once.
  await expect(heading(page)).toHaveText(m.backupCodesTitle);
  const read = page.waitForResponse("**/api/v1/viewer");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await read;
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(heading(page)).toHaveText(zhHK.identity.backupCodesTitle);
  await expect(page.getByText(backupCode)).toBeVisible();
  await page.getByRole("link", { name: "English" }).click();
  await button(page, m.backupCodesSaved).click();
  await expect(heading(page)).toHaveText(m.termsTitle);
});

test("staff sign in with an authenticator or backup code", async ({ page, server }) => {
  server.addAccount({ email, isStaff: true, hasSecondStep: true });
  await page.goto("/en/sign-in");
  await signIn(page);
  await expect(heading(page)).toHaveText(m.secondStepTitle);
  await field(page, m.secondStepCode).fill("111 111");
  await button(page, m.continue).click();
  await expect(page.getByText(m.secondStepWrong)).toBeVisible();
  await field(page, m.secondStepCode).fill(backupCode);
  await button(page, m.continue).click();
  await expect(page).toHaveURL(/\/en\/tutor$/);
});

test("a student saves, changes and removes a parent contact, and the password is asked again", async ({ page, server }) => {
  const account = server.addAccount({ email });
  await openSignedIn(page, "/en/account");
  server.forgetConfirmations();
  const parent = section(page, a.parent);
  await expect(parent).toContainText(a.parentNone);
  await button(page, a.addParent).click();
  await expect(field(page, a.parentName)).toBeFocused();
  await button(page, en.action.save).click();
  await expect(parent.getByText(en.form.required).first()).toBeVisible();
  await field(page, a.parentName).fill("Chan Siu Fong");
  await field(page, m.phone).fill("0000 0001");
  await button(page, en.action.save).click();

  await expect(passwordField(page, m.currentPassword)).toBeFocused();
  await passwordField(page, m.currentPassword).fill("wrong");
  await button(page, m.continue).click();
  await expect(page.getByText(en.error.passwordIncorrect.title)).toBeVisible();
  expect(account.parentContact).toBeNull();
  await passwordField(page, m.currentPassword).fill(password);
  await button(page, m.continue).click();
  await expect(parent.getByText(a.saved, { exact: true })).toBeVisible();
  await expect(parent).not.toContainText(a.parentNone, { timeout: 1 });
  await expect(parent).toContainText("+85200000001");
  await expect(parent).toContainText("from January 2, 2027");
  await expect(button(page, a.changeParent)).toBeFocused();

  await button(page, a.changeParent).click();
  await expect(field(page, m.phone)).toHaveValue("00000001");
  await field(page, a.parentName).fill("陳小芳");
  await button(page, en.action.save).click();
  await expect(parent).toContainText("陳小芳");
  await button(page, a.changeParent).click();
  await button(page, a.removeParent).click();
  await expect(parent).toContainText(a.parentNone);
  expect(account.parentContact).toBeNull();
});

test("another person on the same browser sees nothing of the one before", async ({ page, server }) => {
  server.addAccount({ email, parentContact: { name: "Chan Siu Fong", phone: "+85200000001", changedAt: "2026-12-01T00:00:00.000Z" } });
  server.addAccount({ email: "second@example.invalid" });
  await openSignedIn(page, "/en/account");
  await expect(section(page, a.parent)).toContainText("Chan Siu Fong");
  await button(page, "Tai Man Chan").click();
  await page.getByRole("menuitem", { name: en.action.signOut }).click();
  await expect(page.getByRole("link", { name: en.action.signIn })).toBeVisible();
  await openSignedIn(page, "/en/account", { email: "second@example.invalid" });
  await expect(section(page, a.parent)).toContainText(a.parentNone);
  await expect(page.getByRole("main")).not.toContainText("Chan Siu Fong");
});

test("staff see no parent contact, and confirm with the password and then the app", async ({ page, server }) => {
  const account = server.addAccount({ email, isStaff: true, hasSecondStep: true });
  await page.goto("/en/account/security");
  await signIn(page);
  await field(page, m.secondStepCode).fill(goodCode);
  await button(page, m.continue).click();
  await expect(heading(page)).toHaveText(a.securityTitle);
  server.forgetConfirmations();

  await button(page, a.changePassword).click();
  await passwordField(page, m.newPassword).fill(newPassword);
  await button(page, en.action.save).click();
  await passwordField(page, m.currentPassword).fill(password);
  await button(page, m.continue).click();
  await expect(field(page, m.secondStepCode)).toBeFocused();
  await field(page, m.secondStepCode).fill(goodCode);
  await button(page, m.continue).click();
  await expect(section(page, a.password).getByText(a.passwordSaved)).toBeVisible();
  expect(account.password).toBe(newPassword);

  await button(page, a.replaceSecondStep).click();
  await button(page, m.sendCode).click();
  await enterCode(page);
  await field(page, m.appCode).fill(goodCode);
  await button(page, m.confirmCode).click();
  await expect(page.getByText(backupCode)).toBeVisible();
  // They are shown only once, so nothing else on the page can take their place.
  await expect(button(page, en.action.close)).toHaveCount(0);
  await expect(button(page, a.changePassword)).toBeDisabled();
  await button(page, m.backupCodesSaved).click();
  await expect(button(page, a.changePassword)).toBeEnabled();
  await expect(section(page, a.secondStep).getByText(a.saved)).toBeVisible();

  await page.getByRole("link", { name: a.title }).click();
  await expect(heading(page)).toHaveText(a.title);
  await expect(section(page, a.email)).toBeVisible();
  await expect(section(page, a.parent)).toHaveCount(0);
});

test("a new phone is saved at once, and a new email waits for its code", async ({ page, server }) => {
  const account = server.addAccount({ email });
  await openSignedIn(page, "/en/account");
  await button(page, a.changePerson).click();
  await expect(field(page, m.firstName)).toHaveValue("Tai Man");
  await field(page, m.phone).fill("0000 0002");
  await button(page, en.action.save).click();
  await expect(section(page, a.person)).toContainText("+85200000002");

  await button(page, a.changeEmail).click();
  await field(page, a.newEmail).fill("new@example.invalid");
  await button(page, m.sendCode).click();
  await enterCode(page, "111111");
  await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  expect(account.email).toBe(email);
  expect(server.requestsTo("/account/email")[0]?.body).toEqual({ email: "new@example.invalid", language: "en" });
  await enterCode(page);
  await expect(section(page, a.email)).toContainText("new@example.invalid");
  await expect(button(page, a.changeEmail)).toBeFocused();
});

test("a lost device is signed out from another browser, and then every other one", async ({
  page,
  server,
  browser,
  baseURL,
}) => {
  server.addAccount({ email });
  server.addAccount({ email: "second@example.invalid" });
  server.devicesPerPage = 2;
  const others: Page[] = [];
  for (const address of [email, email, "second@example.invalid"]) {
    const other = await inSecondBrowser(browser, baseURL!, server);
    await openSignedIn(other, "/en/account/security", { email: address });
    others.push(other);
  }
  await openSignedIn(page, "/en/account/security");
  const rows = section(page, a.devices).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await button(page, a.moreDevices).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: a.thisDevice }).getByRole("button")).toHaveCount(0);

  await rows.first().getByRole("button").click();
  await expect(section(page, a.devices).getByText(a.deviceSignedOut)).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole("heading", { name: a.devices, exact: true })).toBeFocused();
  await others[0]!.reload();
  await expect(others[0]!).toHaveURL(/\/en\/sign-in\?next=/);

  await button(page, a.signOutOthers).click();
  await expect(rows).toHaveCount(1);
  await expect(button(page, a.signOutOthers)).toHaveCount(0);
  await others[1]!.reload();
  await expect(others[1]!).toHaveURL(/\/en\/sign-in\?next=/);
  await others[2]!.reload();
  await expect(heading(others[2]!)).toHaveText(a.securityTitle);
  for (const other of others) await other.context().close();
});

test("a common password is refused at its field, and changing it ends the other sessions", async ({
  page,
  server,
  browser,
  baseURL,
}) => {
  server.addAccount({ email });
  const other = await inSecondBrowser(browser, baseURL!, server);
  await openSignedIn(other, "/en/account");
  await openSignedIn(page, "/en/account/security");
  await button(page, a.changePassword).click();
  await passwordField(page, m.newPassword).fill(commonPassword);
  await button(page, en.action.save).click();
  await expect(page.getByText(en.form.tooCommon)).toBeVisible();
  await passwordField(page, m.newPassword).fill(newPassword);
  await button(page, en.action.save).click();
  await expect(section(page, a.devices).getByRole("listitem")).toHaveCount(1);
  await other.reload();
  await expect(other).toHaveURL(/\/en\/sign-in\?next=/);
  await other.context().close();
});

test("backup codes that arrive after the form was closed are still shown", async ({ page, server }) => {
  server.addAccount({ email, isStaff: true, hasSecondStep: true });
  await page.goto("/en/account/security");
  await signIn(page);
  await field(page, m.secondStepCode).fill(goodCode);
  await button(page, m.continue).click();
  await button(page, a.replaceSecondStep).click();
  await button(page, m.sendCode).click();
  await enterCode(page);
  await field(page, m.appCode).fill(goodCode);
  let answer = () => {};
  const isClosed = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/account/second-step/confirm", async (route) => {
    await isClosed;
    await route.fallback();
  });
  await button(page, m.confirmCode).click();
  await button(page, en.action.close).click();
  await button(page, a.changePassword).click();
  answer();
  await expect(page.getByText(backupCode)).toBeVisible();
  await expect(button(page, a.changePassword)).toBeDisabled();
  await button(page, m.backupCodesSaved).click();
  await expect(section(page, a.secondStep).getByText(a.saved)).toBeVisible();
});

test("a choice about news is saved at once, and goes back if that fails", async ({ page, server }) => {
  const account = server.addAccount({ email });
  await openSignedIn(page, "/en/account");
  const news = page.getByRole("switch", { name: a.marketing });
  server.refuseNext("/account/marketing-consent", "INTERNAL");
  await page.getByText(a.marketing).click();
  await expect(alert(page)).toContainText(en.error.internal.title);
  await expect(news).not.toBeChecked();
  await page.getByText(a.marketing).click();
  await expect(news).toBeChecked();
  await expect.poll(() => account.marketingConsent).toBe(true);

  // The server saved this one, but its reply was lost.
  account.marketingConsent = false;
  server.refuseNext("/account/marketing-consent", "INTERNAL");
  await page.getByText(a.marketing).click();
  await expect(alert(page)).toContainText(en.error.internal.title);
  await expect(news).not.toBeChecked();
});

test("changing language keeps the open form and its text", async ({ page, server }) => {
  server.addAccount({ email });
  await openSignedIn(page, "/en/account");
  await button(page, a.addParent).click();
  await field(page, a.parentName).fill("Chan Siu Fong");
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(field(page, zhHK.account.parentName)).toHaveValue("Chan Siu Fong");
});

for (const [locale, { identity, account: wording, action }] of [["en", en], ["zh-HK", zhHK]] as const) {
  test(`@a11y ${locale} account pages pass axe and fit 320 px`, async ({ page, server }) => {
    const account = server.addAccount({ email, isStaff: true });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 800 });
    const check = async () => {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    };
    await page.goto(`/${locale}/recover`);
    await field(page, identity.email).fill(email);
    await check();
    await button(page, identity.sendCode).click();
    await button(page, identity.savePassword).click();
    await expect(field(page, identity.code)).toBeFocused();
    await check();

    await page.goto(`/${locale}/sign-in?next=/${locale}/account/security`);
    await field(page, identity.email).fill(email);
    await passwordField(page, identity.password).fill(password);
    await page.getByRole("main").getByRole("button", { name: action.signIn }).click();
    await button(page, identity.sendCode).click();
    await field(page, identity.code).fill(goodCode);
    await button(page, identity.confirmCode).click();
    await expect(field(page, identity.appCode)).toBeVisible();
    await check();
    await field(page, identity.appCode).fill(goodCode);
    await button(page, identity.confirmCode).click();
    await expect(heading(page)).toHaveText(identity.backupCodesTitle);
    await check();
    await button(page, identity.backupCodesSaved).click();
    await expect(page.getByText(wording.thisDevice)).toBeVisible();
    server.forgetConfirmations();
    await button(page, wording.changePassword).click();
    await passwordField(page, identity.newPassword).fill(newPassword);
    await button(page, action.save).click();
    await expect(passwordField(page, identity.currentPassword)).toBeFocused();
    await check();

    account.isStaff = false;
    account.parentContact = { name: "陳小芳", phone: "+85200000001", changedAt: "2026-12-26T00:00:00.000Z" };
    await page.goto(`/${locale}/account`);
    await button(page, wording.changeParent).click();
    await check();
  });
}

for (const [locale, messages] of [["en", en], ["zh-HK", zhHK]] as const) {
  test(`${locale} account says what news uses and how to ask about one's data`, async ({ page, server }) => {
    server.addAccount({ email });
    await openSignedIn(page, "/en/account");
    await page.goto(`/${locale}/account`);
    const words = messages.account;
    await expect(page.getByRole("switch", { name: words.marketing })).toHaveAccessibleDescription(words.marketingUse);
    const data = page.getByRole("region", { name: words.ownData, exact: true });
    await expect(data).toContainText(words.ownDataRights);
    await expect(data.getByRole("link", { name: words.ownDataAsk })).toHaveAttribute("href", `/${locale}/student/tickets`);
    await button(page, words.addParent).click();
    await expect(page.getByText(words.parentTell)).toBeVisible();
    await expectAccessible(page);
  });
}

for (const [locale, messages] of [["en", en], ["zh-HK", zhHK]] as const) {
  test(`${locale} account names the text about news that it showed, on and off`, async ({ page, server }) => {
    server.addAccount({ email });
    await openSignedIn(page, "/en/account");
    await page.goto(`/${locale}/account`);
    const { marketing } = messages.account;
    const news = page.getByRole("switch", { name: marketing });
    const sent = () => server.requestsTo("/account/marketing-consent").map(({ body }) => body);
    const marketingShown = { wording: currentMarketingWording.account, language: locale };
    await page.getByText(marketing).click();
    await expect.poll(sent).toEqual([{ marketingConsent: true, marketingShown }]);
    await expect(news).toBeChecked();
    await expect(news).not.toHaveAttribute("aria-readonly", "true");
    await page.getByText(marketing).click();
    await expect.poll(sent).toEqual([{ marketingConsent: true, marketingShown }, { marketingConsent: false, marketingShown }]);
    await expect(news).not.toBeChecked();
  });
}
