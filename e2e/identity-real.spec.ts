import { expect } from "@playwright/test";
import { readErrorResponse } from "../src/contracts/api";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { readSimulatedMessages, waitForCode } from "../tests/support/simulated-messages";
import { button, choose, enterCode, field, giveDetails, heading, m, register, signIn } from "./support/identity-pages";
import {
  asAdministrator,
  forgetAttempts,
  hasRealServer,
  messages,
  newEmail,
  newPhone,
  passAMinute,
  registerPerson,
  signOut,
} from "./support/real-server";
import { test } from "./support/real-test";

// These run against the real server and database. CI runs them in its database job.
test.skip(!hasRealServer, "needs the local database and SIMULATED_MESSAGES_DIR");
test.beforeAll(forgetAttempts);

for (const [who, details, shownName] of [
  ["a student", {}, "Tai Man Chan"],
  ["someone with one name", { first: "Suharto", last: null }, "Suharto"],
  ["someone with a Chinese name", { first: "大文", last: "陳" }, "大文陳"],
] as const) {
  test(`${who} registers, signs out, and signs in from a second browser`, async ({ page, browser, baseURL }) => {
    const person = { ...details, email: newEmail(), phone: newPhone() };
    await registerPerson(page, person);
    await signOut(page, shownName);

    const second = await browser.newContext({ baseURL: baseURL! });
    const other = await second.newPage();
    await other.goto("/en/sign-in");
    await signIn(other, person);
    // The email and password are enough.
    await expect(button(other, shownName)).toBeVisible();
    // Signing out here leaves nobody signed in after a reload.
    await signOut(other, shownName);
    await other.reload();
    await expect(other.getByRole("link", { name: en.action.signIn })).toBeVisible();
    await second.close();
  });
}

test("two people can share a phone, and the page never says so", async ({ page, browser, baseURL }) => {
  const phone = newPhone();
  await registerPerson(page, { email: newEmail(), phone });
  await expect(button(page, "Tai Man Chan")).toBeVisible();
  const second = await browser.newContext({ baseURL: baseURL! });
  const other = await second.newPage();
  await registerPerson(other, { email: newEmail(), phone, first: "Siu Ming" });
  await expect(button(other, "Siu Ming Chan")).toBeVisible();
  await second.close();
});

test("an incomplete profile is refused by address and by direct request, then completed once", async ({ page }) => {
  test.skip(!process.env.ADMIN_DATABASE_URL, "needs the administrator");
  const person = { email: newEmail(), phone: newPhone() };
  await registerPerson(page, person);
  await signOut(page, "Tai Man Chan");
  // Like someone imported without a phone.
  await asAdministrator("delete from app.phones where person_id = (select id from identity.users where email = $1)", person.email);
  await page.goto("/en/sign-in");
  await signIn(page, person);
  await expect(heading(page)).toHaveText(m.detailsTitle);
  for (const address of ["/en/sign-in", "/en/register"]) {
    await page.goto(address);
    await expect(heading(page)).toHaveText(m.detailsTitle);
  }
  const { status, body, viewer } = await page.evaluate(async () => {
    const refused = await fetch("/api/v1/account/terms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ terms: "other", privacy: "other" }),
    });
    const { viewer } = await fetch("/api/v1/viewer").then((reply) => reply.json());
    return { status: refused.status, body: await refused.json(), viewer };
  });
  expect(status).toBe(409);
  expect(readErrorResponse(body).code).toBe("CONFLICT");
  expect(viewer).toMatchObject({ displayName: null, workspaces: [], permissions: [], nextStep: "confirmDetails" });

  await giveDetails(page, person);
  await choose(page, m.nameOrder, m.firstNameFirst);
  await button(page, m.continue).click();
  await expect(page).toHaveURL(/\/en\/student$/);
  await signOut(page, "Tai Man Chan");
  await page.goto("/en/sign-in");
  await signIn(page, person);
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("a known and an unknown email look the same, also after five wrong codes", async ({ page, browser, baseURL }) => {
  const known = newEmail();
  await registerPerson(page, { email: known, phone: newPhone() });
  const seen: string[][] = [];
  for (const email of [known, newEmail()]) {
    const context = await browser.newContext({ baseURL: baseURL! });
    const visitor = await context.newPage();
    await visitor.goto("/en/sign-in");
    await signIn(visitor, { email, password: "not the password" });
    await expect(visitor.getByText(en.error.signInFailed.title)).toBeVisible();
    const looks = [await visitor.getByRole("main").innerText()];
    await visitor.goto("/en/register");
    await register(visitor, { email, phone: newPhone() });
    for (let tries = 0; tries < 5; tries++) {
      const answered = visitor.waitForResponse("**/auth/register/confirm");
      // The right code comes from a million, so this one is wrong but for a very small chance.
      await enterCode(visitor, "999999");
      looks.push(String((await answered).status()));
      await expect(visitor.getByText(en.error.codeInvalid.title)).toBeVisible();
      const text = await visitor.getByRole("main").innerText();
      looks.push(text.replaceAll(email, "EMAIL").replace(/\d+ (more minutes?|seconds?)/g, "N"));
    }
    seen.push(looks);
    await context.close();
  }
  expect(seen[0]).toEqual(seen[1]);
  expect(readSimulatedMessages(messages, known).at(-1)?.kind).toBe("alreadyRegistered");
});

test("a new registration code replaces the old one", async ({ page }) => {
  const email = newEmail();
  await page.clock.install();
  await page.goto("/en/register");
  await register(page, { email, phone: newPhone() });
  const old = await waitForCode(messages, email);
  // The server allows a new code after a minute. This moves the first one into the past instead of waiting.
  await passAMinute(email);
  await page.clock.runFor(61_000);
  await button(page, m.sendNewCode).click();
  const fresh = await waitForCode(messages, email, { after: 1 });
  if (old !== fresh) {
    await enterCode(page, old);
    await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
  }
  await enterCode(page, fresh);
  await expect(page).toHaveURL(/\/en\/student$/);
});

test("an outside next address is ignored after signing in", async ({ page }) => {
  const email = newEmail();
  await registerPerson(page, { email, phone: newPhone() });
  await signOut(page, "Tai Man Chan");
  await page.goto("/en/sign-in?next=//example.com/en");
  await signIn(page, { email });
  await expect(page).toHaveURL(/localhost:\d+\/en\/student$/);
});

test("a common password is explained at its field, in Chinese", async ({ page }) => {
  const { identity, form } = zhHK;
  await page.goto("/zh-HK/register");
  await field(page, identity.firstName).fill("大文");
  await page.getByText(identity.oneName).click();
  await field(page, identity.phone).fill(newPhone());
  await field(page, identity.email).fill(newEmail());
  await page.getByLabel(identity.password, { exact: true }).fill("passwordpassword");
  await page.getByText(identity.acceptTerms).click();
  await button(page, identity.registerAction).click();
  await expect(page.getByText(form.tooCommon)).toBeVisible();
});

test("registering gives the Student workspace and no staff workspace", async ({ page }) => {
  const person = { email: newEmail(), phone: newPhone() };
  await registerPerson(page, person);
  await expect(page).toHaveURL(/\/en\/student$/);
  await expect(page.getByRole("navigation", { name: "Student menu" })).toBeVisible();
  for (const address of ["admin", "admin/staff", "tutor", "finance"]) {
    await page.goto(`/en/${address}`);
    await expect(heading(page)).toHaveText(en.error.forbidden.title);
  }
});
