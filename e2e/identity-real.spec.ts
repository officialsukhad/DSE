import { randomInt, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { readErrorResponse } from "../src/contracts/api";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { readSimulatedMessages, waitForCode } from "../tests/support/simulated-messages";
import { button, enterCode, field, giveDetails, heading, m, register, signIn, type Details } from "./support/identity-pages";

const { AUTH_DATABASE_URL, SIMULATED_MESSAGES_DIR: messages = "" } = process.env;

// These run against the real server and database. CI runs them in its database job.
test.skip(!AUTH_DATABASE_URL || !messages, "needs the local database and SIMULATED_MESSAGES_DIR");

const newEmail = () => `${randomUUID()}@example.invalid`;
/** Nobody has a number like this. Tests run at once, so people rarely share one unless a test is about sharing. */
const newPhone = () => String(randomInt(10_000)).padStart(8, "0");
const international = (phone: string) => `+852${phone}`;

/** Registers and stops at the phone step. */
async function registerUntilPhone(page: Page, details: Details & { email: string }) {
  await page.goto("/en/register");
  await register(page, details);
  await enterCode(page, await waitForCode(messages, details.email));
  await expect(heading(page)).toHaveText(m.phoneCodeTitle);
}

async function verifyPhone(page: Page, phone: string) {
  const after = readSimulatedMessages(messages, international(phone)).length;
  await button(page, m.sendCode).click();
  await expect(field(page, m.code)).toBeVisible();
  await enterCode(page, await waitForCode(messages, international(phone), { after }));
}

async function signOut(page: Page, shownName: string) {
  await button(page, shownName).click();
  await page.getByRole("menuitem", { name: en.action.signOut }).click();
  await expect(page.getByRole("link", { name: en.action.signIn })).toBeVisible();
}

for (const [who, details, shownName] of [
  ["a student", {}, "Tai Man Chan"],
  ["someone with one name", { first: "Suharto", last: null }, "Suharto"],
  ["someone with a Chinese name", { first: "大文", last: "陳" }, "大文陳"],
] as const) {
  test(`${who} registers, signs out, and signs in from a second browser`, async ({ page, browser, baseURL }) => {
    const person = { ...details, email: newEmail(), phone: newPhone() };
    await registerUntilPhone(page, person);
    await verifyPhone(page, person.phone);
    await signOut(page, shownName);

    const second = await browser.newContext({ baseURL: baseURL! });
    const other = await second.newPage();
    await other.goto("/en/sign-in");
    await signIn(other, person);
    await giveDetails(other, person);
    await button(other, m.continue).click();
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
  await registerUntilPhone(page, { email: newEmail(), phone });
  await verifyPhone(page, phone);
  await expect(button(page, "Tai Man Chan")).toBeVisible();
  const second = await browser.newContext({ baseURL: baseURL! });
  const other = await second.newPage();
  await registerUntilPhone(other, { email: newEmail(), phone, first: "Siu Ming" });
  await verifyPhone(other, phone);
  await expect(button(other, "Siu Ming Chan")).toBeVisible();
  await second.close();
});

test("an incomplete profile is refused by address and by direct request", async ({ page }) => {
  await registerUntilPhone(page, { email: newEmail(), phone: newPhone() });
  for (const address of ["/en/sign-in", "/en/register"]) {
    await page.goto(address);
    await expect(heading(page)).toHaveText(m.phoneCodeTitle);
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
  expect(viewer).toMatchObject({ displayName: null, workspaces: [], permissions: [], nextStep: "verifyPhone" });
});

test("a known and an unknown email look the same, also after five wrong codes", async ({ page, browser, baseURL }) => {
  const known = newEmail();
  await registerUntilPhone(page, { email: known, phone: newPhone() });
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
  const client = new Client({ connectionString: AUTH_DATABASE_URL! });
  await client.connect();
  await client.query("update identity.codes set created_at = created_at - interval '61 seconds' where destination = $1", [email]);
  await client.end();
  await page.clock.runFor(61_000);
  await button(page, m.sendNewCode).click();
  const fresh = await waitForCode(messages, email, { after: 1 });
  if (old !== fresh) {
    await enterCode(page, old);
    await expect(page.getByText(en.error.codeInvalid.title)).toBeVisible();
  }
  await enterCode(page, fresh);
  await expect(heading(page)).toHaveText(m.phoneCodeTitle);
});

test("a wrong phone is corrected at the last step, and an outside next address is ignored", async ({ page }) => {
  const email = newEmail();
  const [wrong, right] = ["00000001", newPhone()];
  await registerUntilPhone(page, { email, phone: wrong });
  await page.goto("/en/complete-profile?next=//example.com/en");
  await button(page, m.correctPhone).click();
  await giveDetails(page, { phone: right });
  await button(page, m.continue).click();
  await button(page, m.saveChanges).click();
  await expect(heading(page)).toHaveText(m.phoneCodeTitle);
  await verifyPhone(page, right);
  await expect(page).toHaveURL(/localhost:\d+\/en$/);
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
