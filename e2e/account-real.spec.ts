import { expect, test, type Browser, type Page } from "@playwright/test";
import { Secret, TOTP } from "otpauth";
import { en } from "../src/i18n/messages/en";
import { readSimulatedMessages, waitForCode } from "../tests/support/simulated-messages";
import { alert, button, choose, enterCode, field, giveDetails, heading, m, signIn } from "./support/identity-pages";
import { commonPassword, password } from "./support/identity-server";
import {
  allowNextAppCode,
  asAdministrator,
  expireCodes,
  forgetAttempts,
  hasRealServer,
  international,
  messages,
  newEmail,
  newPhone,
  passAMinute,
  passTenMinutes,
  registerUntilPhone,
  signOut,
  verifyPhone,
} from "./support/real-server";

// These run against the real server and database. CI runs them in its database job.
test.skip(!hasRealServer, "needs the local database and SIMULATED_MESSAGES_DIR");
test.beforeAll(forgetAttempts);

const a = en.account;
const newPassword = "other made-up words for testing";
const shownName = "Tai Man Chan";
type Person = { email: string; phone: string };

const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const passwordField = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const appCode = (key: string) => new TOTP({ secret: Secret.fromBase32(key) }).generate();
/** A six-digit code that is not this one. */
const wrongFor = (code: string) => (code === "111111" ? "222222" : "111111");
const kindsTo = (email: string) => readSimulatedMessages(messages, email).map(({ kind }) => kind);
const codesTo = (email: string) => readSimulatedMessages(messages, email).filter((message) => "code" in message).length;

async function newStudent(page: Page): Promise<Person> {
  const person = { email: newEmail(), phone: newPhone() };
  await registerUntilPhone(page, person);
  await verifyPhone(page, person.phone);
  await expect(button(page, shownName)).toBeVisible();
  return person;
}

/** Signs in on a page that then goes on to `address`. */
async function signInTo(page: Page, address: string, person: Person, typed = password) {
  await page.goto(address);
  await signIn(page, { email: person.email, password: typed });
  await giveDetails(page, person);
  await button(page, m.continue).click();
  await expect(page).toHaveURL(new RegExp(`${address}$`));
}

async function inNewBrowser(browser: Browser, baseURL: string) {
  return (await browser.newContext({ baseURL })).newPage();
}

/** The new key for the app, from the link that opens it. */
async function keyFrom(page: Page) {
  const link = page.getByRole("link", { name: m.setUpOpenApp });
  return new URL((await link.getAttribute("href"))!).searchParams.get("secret")!;
}

/** Presses a button that sends a code, and returns the code. */
async function codeAfter(page: Page, email: string, send: string) {
  const after = codesTo(email);
  await button(page, send).click();
  return waitForCode(messages, email, { after });
}

async function confirmPassword(page: Page, typed = password) {
  await passwordField(page, m.currentPassword).fill(typed);
  await button(page, m.continue).click();
}

test("recovery refuses wrong, common, expired and used attempts, then signs out every browser", async ({
  page,
  browser,
  baseURL,
}) => {
  const lost = await inNewBrowser(browser, baseURL!);
  const person = await newStudent(lost);
  await page.goto("/en/recover");
  await field(page, m.email).fill(person.email);
  const old = await codeAfter(page, person.email, m.sendCode);
  await passwordField(page, m.newPassword).fill(newPassword);
  await field(page, m.code).fill(wrongFor(old));
  await button(page, m.savePassword).click();
  await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
  await expireCodes(person.email);
  await field(page, m.code).fill(old);
  await button(page, m.savePassword).click();
  await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();

  await page.goto("/en/recover");
  await field(page, m.email).fill(person.email);
  const code = await codeAfter(page, person.email, m.sendCode);
  await field(page, m.code).fill(code);
  await passwordField(page, m.newPassword).fill(commonPassword);
  await button(page, m.savePassword).click();
  await expect(page.getByText(en.form.tooCommon)).toBeVisible();
  // The refused password did not use up the code.
  await passwordField(page, m.newPassword).fill(newPassword);
  await button(page, m.savePassword).click();
  await expect(heading(page)).toHaveText(m.recoverDoneTitle);
  await expect.poll(() => kindsTo(person.email)).toContain("passwordChanged");

  await lost.goto("/en/account");
  await expect(lost).toHaveURL(/\/en\/sign-in\?next=/);
  await lost.context().close();
  await page.goto("/en/sign-in");
  await signIn(page, person);
  await expect(alert(page)).toContainText(en.error.signInFailed.title);
  await signIn(page, { email: person.email, password: newPassword });
  await expect(heading(page)).toHaveText(m.detailsTitle);
});

test("recovery looks the same for an unknown email, which gets no message", async ({ page }) => {
  const person = await newStudent(page);
  await signOut(page, shownName);
  const unknown = newEmail();
  const seen: string[] = [];
  for (const email of [person.email, unknown]) {
    await page.goto("/en/recover");
    await field(page, m.email).fill(email);
    await button(page, m.sendCode).click();
    await field(page, m.code).fill("999999");
    await passwordField(page, m.newPassword).fill(newPassword);
    await button(page, m.savePassword).click();
    await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
    const text = await page.getByRole("main").innerText();
    seen.push(text.replaceAll(email, "EMAIL").replace(/\d+ (more minutes?|seconds?)/g, "N"));
  }
  expect(seen[0]).toBe(seen[1]);
  await expect.poll(() => kindsTo(person.email)).toContain("recoveryCode");
  expect(kindsTo(unknown)).toEqual([]);
});

test("a parent contact needs the password, tells the student, and nobody else sees it", async ({
  page,
  browser,
  baseURL,
}) => {
  const person = await newStudent(page);
  await page.goto("/en/account");
  await passTenMinutes(person.email);
  const parent = section(page, a.parent);
  await button(page, a.addParent).click();
  await field(page, a.parentName).fill("Chan Siu Fong");
  await field(page, m.phone).fill("0000 0001");
  await button(page, en.action.save).click();
  await confirmPassword(page, "not the password");
  await expect(page.getByText(en.error.passwordIncorrect.title)).toBeVisible();
  await confirmPassword(page);
  await expect(parent.getByText(a.saved, { exact: true })).toBeVisible();
  await expect(parent).toContainText("Chan Siu Fong");
  await expect.poll(() => kindsTo(person.email)).toContain("parentContactChanged");

  const other = await inNewBrowser(browser, baseURL!);
  await newStudent(other);
  const reply = other.waitForResponse("**/api/v1/account");
  await other.goto("/en/account");
  expect(await (await reply).text()).not.toContain("Chan Siu Fong");
  await expect(section(other, a.parent)).toContainText(a.parentNone);
  await other.context().close();

  await button(page, a.changeParent).click();
  await field(page, a.parentName).fill("陳小芳");
  await button(page, en.action.save).click();
  await expect(parent).toContainText("陳小芳");
  await button(page, a.changeParent).click();
  await button(page, a.removeParent).click();
  await expect(parent).toContainText(a.parentNone);
  await page.reload();
  await expect(parent).toContainText(a.parentNone);
});

test("a new phone, a new email and the news choice are saved", async ({ page }) => {
  const person = await newStudent(page);
  await page.goto("/en/account");
  const phone = newPhone();
  await button(page, a.changePerson).click();
  await field(page, m.phone).fill(phone);
  await button(page, en.action.save).click();
  await expect(page.getByText(a.phoneCode)).toBeVisible();
  await passAMinute(international(person.phone));
  await verifyPhone(page, phone);
  await expect(section(page, a.person)).toContainText(international(phone));

  const email = newEmail();
  await button(page, a.changeEmail).click();
  await field(page, a.newEmail).fill(email);
  const code = await codeAfter(page, email, m.sendCode);
  await passTenMinutes(person.email);
  await enterCode(page, code);
  // Asking for the password did not use up the code.
  await confirmPassword(page);
  await expect(section(page, a.email)).toContainText(email);
  await expect.poll(() => kindsTo(person.email)).toContain("emailChanged");

  const saved = page.waitForResponse("**/account/marketing-consent");
  await page.getByText(a.marketing).click();
  await saved;
  await page.reload();
  await expect(page.getByRole("switch", { name: a.marketing })).toBeChecked();
});

test("a lost device is signed out from another browser, and a new password ends the rest", async ({
  page,
  browser,
  baseURL,
}) => {
  const lost = await inNewBrowser(browser, baseURL!);
  const person = await newStudent(lost);
  const third = await inNewBrowser(browser, baseURL!);
  await signInTo(third, "/en/account", person);
  await signInTo(page, "/en/account/security", person);
  const rows = section(page, a.devices).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  // The one used last comes first, so the lost one is at the end.
  await rows.last().getByRole("button").click();
  await expect(rows).toHaveCount(2);
  await lost.goto("/en/account");
  await expect(lost).toHaveURL(/\/en\/sign-in\?next=/);

  await button(page, a.changePassword).click();
  await passwordField(page, m.newPassword).fill(newPassword);
  await button(page, en.action.save).click();
  await expect(rows).toHaveCount(1);
  await third.reload();
  await expect(third).toHaveURL(/\/en\/sign-in\?next=/);
  await signInTo(third, "/en/account/security", person, newPassword);
  await button(third, a.signOutOthers).click();
  await expect(section(third, a.devices).getByRole("listitem")).toHaveCount(1);
  await page.reload();
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
  await Promise.all([lost, third].map((other) => other.context().close()));
});

test("an invited member of staff sets a password and an authenticator app, and uses a backup code", async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(!process.env.ADMIN_DATABASE_URL, "needs the administrator, because no page gives staff access yet");
  const person = { email: newEmail(), phone: newPhone() };
  await asAdministrator(
    `with person as (insert into identity.users (email, email_verified, language) values ($1, false, 'en') returning id)
      insert into app.workspace_access (person_id, workspace) select id, 'tutor' from person`,
    person.email,
  );
  await page.goto("/en/recover");
  await field(page, m.email).fill(person.email);
  const code = await codeAfter(page, person.email, m.sendCode);
  await field(page, m.code).fill(code);
  await passwordField(page, m.newPassword).fill(password);
  await button(page, m.savePassword).click();
  await page.getByRole("main").getByRole("link", { name: en.action.signIn }).click();
  await signIn(page, person);

  // The key comes only after the emailed code, so a stolen password is not enough.
  await expect(heading(page)).toHaveText(m.setUpSecondStepTitle);
  const emailed = await codeAfter(page, person.email, m.sendCode);
  await enterCode(page, wrongFor(emailed));
  await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
  await expect(page.getByRole("link", { name: m.setUpOpenApp })).toHaveCount(0);
  await enterCode(page, emailed);
  await field(page, m.appCode).fill(appCode(await keyFrom(page)));
  await button(page, m.confirmCode).click();
  await expect(heading(page)).toHaveText(m.backupCodesTitle);
  const backupCodes = await page.getByRole("main").getByRole("listitem").allInnerTexts();
  expect(backupCodes).toHaveLength(10);
  await button(page, m.backupCodesSaved).click();
  await expect(heading(page)).toHaveText(m.termsTitle);
  await page.getByText(m.acceptTerms).click();
  await button(page, m.continue).click();
  await giveDetails(page, person);
  await choose(page, m.nameOrder, m.firstNameFirst);
  await button(page, m.continue).click();
  await verifyPhone(page, person.phone);
  await expect(button(page, shownName)).toBeVisible();

  // A backup code works once.
  const second = await inNewBrowser(browser, baseURL!);
  await second.goto("/en/account/security");
  await signIn(second, person);
  await field(second, m.secondStepCode).fill(backupCodes[0]!);
  await button(second, m.continue).click();
  await giveDetails(second, person);
  await button(second, m.continue).click();
  await expect(heading(second)).toHaveText(a.securityTitle);
  await passTenMinutes(person.email);
  await button(second, a.replaceSecondStep).click();
  await passAMinute(person.email);
  const replaceCode = await codeAfter(second, person.email, m.sendCode);
  await enterCode(second, replaceCode);
  await confirmPassword(second);
  await field(second, m.secondStepCode).fill(backupCodes[0]!);
  await button(second, m.continue).click();
  await expect(second.getByText(m.secondStepWrong)).toBeVisible();
  await field(second, m.secondStepCode).fill(backupCodes[1]!.toLowerCase());
  await button(second, m.continue).click();
  const newKey = await keyFrom(second);
  await allowNextAppCode(person.email);
  await field(second, m.appCode).fill(appCode(newKey));
  await button(second, m.confirmCode).click();
  await expect(second.getByText(m.backupCodesIntro)).toBeVisible();
  await expect(button(second, en.action.close)).toHaveCount(0);
  await button(second, m.backupCodesSaved).click();
  await expect(section(second, a.secondStep).getByText(a.saved)).toBeVisible();
  await second.goto("/en/account");
  await expect(section(second, a.email)).toBeVisible();
  await expect(section(second, a.parent)).toHaveCount(0);
  await second.context().close();
});
