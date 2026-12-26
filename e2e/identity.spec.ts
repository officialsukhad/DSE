import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import { currentMarketingWording } from "../src/contracts/marketing-wording";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import {
  alert,
  button,
  choose,
  defaultEmail as email,
  enterCode,
  field,
  giveDetails,
  heading,
  m,
  register,
  signIn,
} from "./support/identity-pages";
import { goodCode, IdentityServer, password } from "./support/identity-server";
import { expectAccessible, expectFits } from "./support/site-test";

const test = base.extend<{ server: IdentityServer }>({
  server: async ({ context }, provide) => {
    const server = new IdentityServer();
    await server.attach(context);
    await provide(server);
  },
});

for (const [who, details, shownName] of [
  ["a student", {}, "Tai Man Chan"],
  ["someone with one name", { first: "Suharto", last: null }, "Suharto"],
  ["someone with a Chinese name", { first: "大文", last: "陳" }, "大文陳"],
] as const) {
  test(`${who} registers, signs out, and signs in from a second browser`, async ({ page, server, browser, baseURL }) => {
    await page.goto("/en/register");
    await register(page, details);
    await expect(heading(page)).toHaveText(m.emailCodeTitle);
    await enterCode(page);
    await expect(page).toHaveURL(/\/en\/student$/);
    await button(page, shownName).click();
    await page.getByRole("menuitem", { name: en.action.signOut }).click();
    await expect(page.getByRole("link", { name: en.action.signIn })).toBeVisible();

    const second = await browser.newContext({ baseURL: baseURL! });
    await server.attach(second);
    const other = await second.newPage();
    await other.goto("/en/sign-in");
    await signIn(other);
    await expect(other).toHaveURL(/\/en\/student$/);
    await expect(button(other, shownName)).toBeVisible();
    await second.close();
  });
}

test("a wrong email and a wrong password look the same, and only the email stays", async ({ page, server }) => {
  server.addAccount({ email });
  const seen: string[] = [];
  for (const change of [{ password: "wrong" }, { email: "nobody@example.invalid" }]) {
    await page.goto("/en/sign-in");
    await signIn(page, change);
    await expect(alert(page)).toContainText(en.error.signInFailed.title);
    await expect(page.getByLabel(m.password, { exact: true })).toHaveValue("");
    await expect(page.getByLabel(m.password, { exact: true })).toBeFocused();
    await expect(field(page, m.email)).not.toHaveValue("");
    seen.push((await page.getByRole("main").innerText()).trim());
  }
  expect(seen[0]).toBe(seen[1]);
});

test("registering a known email looks the same as a new one, also after five wrong codes", async ({ page, server }) => {
  const seen: string[][] = [];
  for (const isKnown of [false, true]) {
    if (isKnown) server.addAccount({ email });
    await page.goto("/en/register");
    await register(page);
    const steps: string[] = [];
    for (let tries = 0; tries < 5; tries++) {
      await enterCode(page, "111111");
      await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
      // The seconds left before another code depend on how fast this test runs.
      steps.push((await page.getByRole("main").innerText()).replace(/\d+ (more minutes?|seconds?)/g, "N"));
    }
    seen.push(steps);
  }
  expect(seen[0]).toEqual(seen[1]);
});

test("an incomplete profile is sent to its step, and back to the page it wanted", async ({ page, server, context }) => {
  server.addAccount({ email, firstName: null, lastName: null, phone: null, hasAcceptedTerms: false });
  await page.goto("/en/complete-profile?next=/en%3Fsubject=maths");
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
  await signIn(page);
  await expect(heading(page)).toHaveText(m.termsTitle);

  await button(page, m.continue).click();
  await expect(page.getByText(m.acceptRequired)).toBeVisible();
  await page.getByText(m.acceptTerms).click();
  await button(page, m.continue).click();
  await expect(heading(page)).toHaveText(m.detailsTitle);
  await expect(heading(page)).toBeFocused();

  await page.goto("/en/register");
  await expect(heading(page)).toHaveText(m.detailsTitle);
  await page.goto("/en/complete-profile?next=/en%3Fsubject=maths");
  await giveDetails(page);
  await button(page, m.continue).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await choose(page, m.nameOrder, m.lastNameFirst);
  await button(page, m.continue).click();
  await expect(page).toHaveURL(/\/en\?subject=maths$/);

  // Once saved, they are never asked for again.
  server.endSession(context);
  await page.goto("/en/sign-in");
  await signIn(page);
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("a next address on another site is ignored", async ({ page, server }) => {
  server.addAccount({ email });
  await page.goto("/en/sign-in?next=//example.com/en");
  await signIn(page);
  await expect(page).toHaveURL(/localhost:\d+\/en\/student$/);
});

test("details that differ change only after the person confirms them", async ({ page, server }) => {
  // An imported person, whose phone nobody had.
  const account = server.addAccount({ email, lastName: "Wong", phone: null });
  await page.goto("/en/sign-in");
  await signIn(page);
  await giveDetails(page, { last: "Cahn", phone: "0000 0001" });
  await choose(page, m.nameOrder, m.firstNameFirst);
  await button(page, m.continue).click();
  await expect(alert(page)).toContainText(": Last name.");
  await expect(page.getByRole("main")).not.toContainText("Wong");
  expect(account.lastName).toBe("Wong");

  await field(page, m.lastName).fill("Cheung");
  await expect(button(page, m.saveChanges)).toHaveCount(0);
  await button(page, m.continue).click();
  await expect(alert(page)).toContainText(": Last name.");
  await button(page, m.saveChanges).click();
  await expect(button(page, "Tai Man Cheung")).toBeVisible();
  expect(account.phone).toBe("+85200000001");
});

test("a wait counts down, then the button works again", async ({ page, server }) => {
  server.addAccount({ email });
  await page.goto("/en/sign-in");
  server.refuseNext("/auth/sign-in", "RATE_LIMITED", { retryAfterSeconds: 2 });
  await signIn(page);
  const submit = page.getByRole("main").getByRole("button", { name: en.action.signIn });
  await expect(alert(page)).toHaveText(en.error.rateLimited.title);
  await expect(page.getByText(/Try again in [12] seconds?\./)).toBeVisible();
  await expect(submit).toBeDisabled();
  await expect(submit).toBeEnabled({ timeout: 5000 });
  await submit.click();
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("a lost reply is tried again with the same key, and pressing twice sends once", async ({ page, server }) => {
  await page.goto("/en/register");
  server.next.set("/auth/register", "lost");
  await register(page);
  await expect(alert(page)).toContainText(en.state.writeUnconfirmed);
  await expect(field(page, m.firstName)).toHaveValue("Tai Man");
  await button(page, m.registerAction).dblclick();
  await expect(heading(page)).toHaveText(m.emailCodeTitle);
  const keys = server.requestsTo("/auth/register").map(({ key }) => key);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});

test("a code that worked although its reply was lost moves the person on", async ({ page, server }) => {
  server.addAccount({ email, isEmailVerified: false });
  await page.goto("/en/sign-in");
  await signIn(page);
  await button(page, m.sendCode).click();
  server.next.set("/auth/email-code/confirm", "lost");
  await enterCode(page);
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("a registration whose last reply was lost suggests signing in, which works", async ({ page, server }) => {
  await page.goto("/en/register");
  await register(page);
  server.next.set("/auth/register/confirm", "lost");
  await enterCode(page);
  await expect(page.getByText(m.mayBeRegistered)).toBeVisible();
  // The code was used, so it no longer works. The way out stays on the page.
  await button(page, m.confirmCode).click();
  await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
  await page.getByRole("link", { name: m.signInLink }).click();
  await signIn(page);
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("a short wait before the next code is not called too many attempts", async ({ page, server }) => {
  server.addAccount({ email, isEmailVerified: false });
  await page.goto("/en/sign-in");
  await signIn(page);
  server.refuseNext("/auth/email-code", "RATE_LIMITED", { retryAfterSeconds: 2 });
  await button(page, m.sendCode).click();
  await expect(page.getByText(m.shortWait)).toBeVisible();
  await expect(page.getByText(en.error.rateLimited.title)).toHaveCount(0);
  await expect(button(page, m.sendCode)).toBeDisabled();
  await button(page, m.sendCode).click();
  await expect(field(page, m.code)).toBeVisible();
});

test("a new code replaces the old one without sending the password again", async ({ page, server }) => {
  await page.clock.install();
  await page.goto("/en/register");
  await register(page);
  const resend = button(page, m.sendNewCode);
  await expect(resend).toBeDisabled();
  await page.clock.runFor(61_000);
  await resend.click();
  await expect.poll(() => server.requestsTo("/auth/register/resend").length).toBe(1);
  expect(server.requestsTo("/auth/register/resend")[0]?.body).toEqual({ challengeId: "challenge-1" });
  await expect(resend).toBeDisabled();
  await enterCode(page, "000 000");
  await expect(button(page, "Tai Man Chan")).toBeVisible();
});

test("a registration that has ended starts again, with the details kept", async ({ page, server }) => {
  await page.clock.install();
  await page.goto("/en/register");
  await register(page);
  await expect(heading(page)).toHaveText(m.emailCodeTitle);
  await page.clock.runFor(61_000);
  server.refuseNext("/auth/register/resend", "NOT_FOUND");
  await button(page, m.sendNewCode).click();
  await expect(alert(page)).toHaveText(m.registrationEnded);
  await expect(field(page, m.firstName)).toHaveValue("Tai Man");
  await expect(page.getByLabel(m.password, { exact: true })).toHaveValue("");
});

test("a step finished in another tab moves this one on", async ({ page, server }) => {
  const account = server.addAccount({ email, hasAcceptedTerms: false });
  await page.goto("/en/sign-in");
  await signIn(page);
  await expect(heading(page)).toHaveText(m.termsTitle);
  account.hasAcceptedTerms = true;
  server.refuseNext("/account/terms", "CONFLICT");
  await page.getByText(m.acceptTerms).click();
  await button(page, m.continue).click();
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("terms replaced since they were first read are shown at once, and accepted the first time", async ({ page, server }) => {
  server.terms = { terms: "1", privacy: "1" };
  server.addAccount({ email, hasAcceptedTerms: false });
  await page.goto("/en/register");
  await expect(field(page, m.firstName)).toBeVisible();
  server.terms = { terms: "2", privacy: "1" };
  await page.getByRole("main").getByRole("link", { name: m.signInLink }).click();
  // Both pages have an email and a password.
  await expect(heading(page)).toHaveText(m.signInTitle);
  await signIn(page);
  await expect(heading(page)).toHaveText(m.termsTitle);
  await expect(page.getByText(m.legalLink.replace("{document}", m.legalName.terms).replace("{version}", "2"))).toBeVisible();
  await page.getByText(m.acceptTerms).click();
  await button(page, m.continue).click();
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("changing language keeps the step and typed text, but not the password", async ({ page, server }) => {
  server.addAccount({ email });
  await page.goto("/en/register");
  await expect(heading(page)).toHaveText(m.registerTitle);
  await giveDetails(page);
  await page.getByLabel(m.password, { exact: true }).fill(password);
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(heading(page)).toHaveText(zhHK.identity.registerTitle);
  await expect(field(page, zhHK.identity.firstName)).toHaveValue("Tai Man");
  await expect(page.getByLabel(zhHK.identity.password, { exact: true })).toHaveValue("");

  // Another page, then back: nothing typed is left for the next person.
  await page.getByRole("link", { name: zhHK.identity.signInLink }).click();
  await expect(heading(page)).toHaveText(zhHK.identity.signInTitle);
  await page.goBack();
  await expect(field(page, zhHK.identity.firstName)).toHaveValue("");
});

test("nothing typed is kept in the browser's storage or the address", async ({ page, server }) => {
  server.addAccount({ email, firstName: null });
  await page.goto("/en/sign-in");
  await signIn(page);
  await giveDetails(page);
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]));
  for (const typed of [password, email, "Tai Man", "0000"]) expect(kept).not.toContain(typed);
});

test("registration that is switched off says so before the form", async ({ page, server }) => {
  server.isRegistrationOpen = false;
  await page.goto("/en/register");
  await expect(page.getByText(m.registrationClosed)).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
});

test("new terms published while the form is open must be accepted again", async ({ page, server }) => {
  await page.goto("/en/register");
  await expect(field(page, m.firstName)).toBeVisible();
  server.terms = { terms: "draft-2", privacy: "draft-1" };
  await register(page);
  await expect(page.getByText(m.termsChanged)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: m.acceptTerms })).not.toBeChecked();
  await page.getByText(m.acceptTerms).click();
  await button(page, m.registerAction).click();
  await expect(heading(page)).toHaveText(m.emailCodeTitle);
});

for (const [locale, messages] of [["en", en], ["zh-HK", zhHK]] as const) {
  test(`${locale} terms that are published are linked with their version, and a draft is only named`, async ({ page, server }) => {
    server.terms = { terms: "3", privacy: "draft-1" };
    const { legalLink, legalDraft, legalName } = messages.identity;
    await page.goto(`/${locale}/register`);
    const link = page.getByRole("link", { name: legalLink.replace("{document}", legalName.terms).replace("{version}", "3") });
    await expect(link).toHaveAttribute("href", `/${locale}/policies/terms`);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(page.getByText(legalDraft.replace("{document}", legalName.privacy).replace("{version}", "draft-1"))).toBeVisible();
    await expect(page.getByRole("link", { name: legalName.privacy })).toHaveCount(0);
  });
}

test("an unverified email is checked first, and staff then set up their second step", async ({ page, server }) => {
  server.addAccount({ email, isEmailVerified: false, isStaff: true });
  await page.goto("/en/sign-in");
  await signIn(page);
  await expect(heading(page)).toHaveText(m.emailCodeTitle);
  await button(page, m.sendCode).click();
  await enterCode(page);
  await expect(heading(page)).toHaveText(m.setUpSecondStepTitle);
  await page.getByRole("main").getByRole("button", { name: en.action.signOut }).click();
  await expect(field(page, m.email)).toHaveValue("");
});

test("a sign-out that fails says that the person is still signed in", async ({ page, server }) => {
  server.addAccount({ email, firstName: null });
  await page.goto("/en/sign-in");
  await signIn(page);
  const signOut = page.getByRole("main").getByRole("button", { name: en.action.signOut });
  server.refuseNext("/auth/sign-out", "INTERNAL");
  await signOut.click();
  await expect(alert(page)).toHaveText(m.signOutFailed);
  await signOut.click();
  await expect(heading(page)).toHaveText(m.signInTitle);
});

test("a session that ended returns to sign-in", async ({ page, server, context }) => {
  server.addAccount({ email, firstName: null });
  await page.goto("/en/sign-in");
  await signIn(page);
  await giveDetails(page);
  await choose(page, m.nameOrder, m.firstNameFirst);
  server.endSession(context);
  await button(page, m.continue).click();
  await expect(page).toHaveURL(/\/en\/sign-in$/);
  await expect(field(page, m.email)).toBeVisible();
});

test("signing in works by keyboard, and the password can be shown", async ({ page, server }) => {
  server.addAccount({ email });
  await page.goto("/en/sign-in");
  await field(page, m.email).focus();
  await page.keyboard.type(email);
  await page.keyboard.press("Tab");
  await page.keyboard.type(password);
  await page.keyboard.press("Tab");
  await expect(button(page, m.showPassword)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field(page, m.password)).toHaveValue(password);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/en\/student$/);
});

for (const [locale, { identity, action }] of [["en", en], ["zh-HK", zhHK]] as const) {
  test(`@a11y ${locale} sign-in pages pass axe and fit 320 px, with errors showing`, async ({ page, server }) => {
    server.addAccount({ email, firstName: null, isEmailVerified: false, hasAcceptedTerms: false });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 800 });
    const main = page.getByRole("main");
    const check = async () => {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    };

    await page.goto(`/${locale}/register`);
    await button(page, identity.registerAction).click();
    await expect(field(page, identity.firstName)).toBeFocused();
    await check();

    await page.goto(`/${locale}/sign-in`);
    await field(page, identity.email).fill(email);
    await page.getByLabel(identity.password, { exact: true }).fill(password);
    await main.getByRole("button", { name: action.signIn }).click();
    await expect(heading(page)).toHaveText(identity.emailCodeTitle);
    await button(page, identity.sendCode).click();
    await enterCodeIn(page, identity, "111111");
    await check();
    await field(page, identity.code).fill(goodCode);
    await button(page, identity.confirmCode).click();
    await expect(heading(page)).toHaveText(identity.termsTitle);
    await check();
    await page.getByText(identity.acceptTerms).click();
    await button(page, identity.continue).click();
    await expect(heading(page)).toHaveText(identity.detailsTitle);
    await button(page, identity.continue).click();
    await check();
  });
}

async function enterCodeIn(page: Page, wording: { code: string; confirmCode: string }, code: string) {
  await field(page, wording.code).fill(code);
  await button(page, wording.confirmCode).click();
  await expect(page.locator("[data-invalid]").first()).toBeVisible();
}

for (const [locale, messages] of [["en", en], ["zh-HK", zhHK]] as const) {
  test(`${locale} registration says how the details are used before they are sent`, async ({ page, server }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`/${locale}/register`);
    const { dataNotice, marketing, marketingUse } = messages.identity;
    const notice = page.getByRole("region", { name: dataNotice.title });
    await expect(notice.getByRole("listitem")).toHaveText([
      dataNotice.requiredToRegister,
      dataNotice.purpose,
      dataNotice.recipients,
      dataNotice.rights,
    ]);
    const news = page.getByRole("checkbox", { name: marketing });
    await expect(news).not.toBeChecked();
    await expect(news).toHaveAccessibleDescription(marketingUse);
    await expectAccessible(page);
    await expectFits(page);
    expect(server.requestsTo("/auth/register")).toHaveLength(0);
  });

  test(`${locale} a missing name or phone is asked for with how it is used`, async ({ page, server }) => {
    server.addAccount({ email, firstName: null, lastName: null, phone: null });
    const { dataNotice, detailsTitle } = messages.identity;
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/en/sign-in");
    await signIn(page);
    await expect(heading(page)).toHaveText(m.detailsTitle);
    await page.goto(`/${locale}/complete-profile`);
    await expect(heading(page)).toHaveText(detailsTitle);
    const notice = page.getByRole("region", { name: dataNotice.title });
    await expect(notice.getByRole("listitem")).toHaveText([
      dataNotice.requiredToContinue,
      dataNotice.purpose,
      dataNotice.recipients,
      dataNotice.rights,
    ]);
    await expectAccessible(page);
    await expectFits(page);
  });
}

for (const [first, last, link] of [["en", "zh-HK", "繁體中文"], ["zh-HK", "en", "English"]] as const) {
  test(`a registration sent in ${last} names the text about news in that language`, async ({ page, server }) => {
    const words = { en, "zh-HK": zhHK }[last].identity;
    await page.goto(`/${first}/register`);
    await page.getByRole("link", { name: link }).click();
    await expect(page).toHaveURL(new RegExp(`/${last}/register$`));
    await field(page, words.firstName).fill("Suharto");
    await page.getByText(words.oneName).click();
    await field(page, words.phone).fill("0000 0001");
    await field(page, words.email).fill(email);
    await page.getByLabel(words.password, { exact: true }).fill(password);
    await page.getByText(words.acceptTerms).click();
    await page.getByText(words.marketing).click();
    await button(page, words.registerAction).click();
    await expect(heading(page)).toHaveText(words.emailCodeTitle);
    expect(server.requestsTo("/auth/register")[0]!.body).toMatchObject({
      marketingConsent: true,
      marketingShown: { wording: currentMarketingWording.registration, language: last },
    });
  });
}
