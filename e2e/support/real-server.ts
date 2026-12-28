import { randomInt, randomUUID } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import { Secret, TOTP } from "otpauth";
import { Client } from "pg";
import type { StaffWorkspace } from "../../src/contracts/staff";
import { en } from "../../src/i18n/messages/en";
import { readSimulatedMessages, waitForCode } from "../../tests/support/simulated-messages";
import { button, enterCode, field, heading, m, register, signIn, type Details } from "./identity-pages";
import { password } from "./identity-server";

const { ADMIN_DATABASE_URL, AUTH_DATABASE_URL, SIMULATED_MESSAGES_DIR = "" } = process.env;

export const messages = SIMULATED_MESSAGES_DIR;
export const hasRealServer = Boolean(AUTH_DATABASE_URL && messages);

export const newEmail = () => `${randomUUID()}@example.invalid`;
/** Nobody has a number like this. Tests run at once, so people rarely share one unless a test is about sharing. */
export const newPhone = () => String(randomInt(10_000)).padStart(8, "0");
export const international = (phone: string) => `+852${phone}`;

async function query(connectionString: string, text: string, values: unknown[]) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return (await client.query(text, values)).rows;
  } finally {
    await client.end();
  }
}

const asServer = (text: string, ...values: unknown[]) => query(AUTH_DATABASE_URL!, text, values);

/** What no login of the app may do. The administrator's address names another database on the same computer. */
export function asAdministrator(text: string, ...values: unknown[]) {
  const address = new URL(ADMIN_DATABASE_URL!);
  address.pathname = new URL(AUTH_DATABASE_URL!).pathname;
  return query(address.href, text, values);
}

/** Every local browser counts as one network, so repeated runs would reach its limits, and the day's total of emails. */
export async function forgetAttempts() {
  await asServer("delete from identity.attempts");
  await asServer("delete from identity.sent_emails");
}

/** The server allows a new code after a minute. This moves the earlier ones into the past instead of waiting. */
export const passAMinute = (email: string) =>
  asServer("update identity.codes set created_at = created_at - interval '61 seconds' where destination = $1", email);

/** The server then asks for the password, and for staff the second step, before a sensitive change. */
export const passTenMinutes = (email: string) =>
  asServer(
    `update identity.sessions set password_confirmed_at = password_confirmed_at - interval '11 minutes',
      second_step_confirmed_at = second_step_confirmed_at - interval '11 minutes'
      where user_id = (select id from identity.users where email = $1)`,
    email,
  );

export const expireCodes = (email: string) =>
  asServer(
    "update identity.codes set created_at = created_at - interval '11 minutes', expires_at = now() - interval '1 second' where destination = $1",
    email,
  );

/** An authenticator code works once. This lets a test use the next one without waiting 30 seconds for it. */
export const allowNextAppCode = (email: string) =>
  asServer(
    "update identity.second_steps set last_time_slot = 0 where user_id = (select id from identity.users where email = $1)",
    email,
  );

/** Registers, which signs the person in. Files that run side by side would together reach the 100 emails an hour of one network. */
export async function registerPerson(page: Page, details: Details & { email: string }) {
  await forgetAttempts();
  await page.goto("/en/register");
  await register(page, details);
  await enterCode(page, await waitForCode(messages, details.email));
  await expect(page).toHaveURL(/\/en\/student$/);
}

export async function signOut(page: Page, shownName: string) {
  await button(page, shownName).click();
  await page.getByRole("menuitem", { name: en.action.signOut }).click();
  await expect(page.getByRole("link", { name: en.action.signIn })).toBeVisible();
}

export type Person = { email: string; phone: string };
export const shownName = "Tai Man Chan";
/** The code that the authenticator app shows now. */
export const appCode = (key: string) => new TOTP({ secret: Secret.fromBase32(key) }).generate();
export const codesTo = (email: string) => readSimulatedMessages(messages, email).filter((message) => "code" in message).length;

export async function newStudent(page: Page): Promise<Person> {
  const person = { email: newEmail(), phone: newPhone() };
  await registerPerson(page, person);
  await expect(button(page, shownName)).toBeVisible();
  return person;
}

/** Signs in on a page that then goes on to `address`. */
export async function signInTo(page: Page, address: string, person: Person, typed = password) {
  await page.goto(address);
  await signIn(page, { email: person.email, password: typed });
  await expect(page).toHaveURL(new RegExp(`${address}$`));
}

export async function inNewBrowser(browser: Browser, baseURL: string) {
  return (await browser.newContext({ baseURL })).newPage();
}

/**
 * Gives someone who has registered exactly these staff workspaces, as the administrator of the database.
 * Only for access that a test is not about. The staff page gives it otherwise.
 */
export async function giveOnly({ email }: Person, workspaces: readonly StaffWorkspace[]) {
  await asAdministrator(
    `select app.save_staff_access(null, 'staff.changed', id, $2::text[], 'For a test', null)
      from identity.users where email = $1`,
    email,
    workspaces,
  );
}

/** Signs in someone who has just become staff, up to the end of setting up their app. Returns the key of their app. */
export async function signInAsNewStaff(page: Page, address: string, { email }: { email: string }) {
  await page.goto(address);
  await signIn(page, { email });
  await expect(heading(page)).toHaveText(m.setUpSecondStepTitle);
  await enterCode(page, await codeAfter(page, email, m.sendCode));
  const key = await keyFrom(page);
  await field(page, m.appCode).fill(appCode(key));
  await button(page, m.confirmCode).click();
  await button(page, m.backupCodesSaved).click();
  return key;
}

/** Someone who registered and then became staff, on the page at `address`. */
export async function newStaff(page: Page, workspace: StaffWorkspace, address: string, title: string) {
  const person = await newStudent(page);
  await giveOnly(person, [workspace]);
  const key = await signInAsNewStaff(page, address, person);
  await expect(heading(page)).toHaveText(title);
  return { ...person, key };
}
/** The same, on the first page of the workspace, whatever that is called. */
export async function newStaffAnywhere(page: Page, path: "tutor" | "admin" | "finance" | "marketing" | "support-desk" | "content") {
  const person = await newStudent(page);
  await giveOnly(person, [path === "support-desk" ? "support" : path]);
  await signInAsNewStaff(page, `/en/${path}`, person);
  await expect(page).toHaveURL(new RegExp(`/en/${path}$`));
}
export const newSuperAdmin = (page: Page) => newStaff(page, "admin", "/en/admin/staff", en.staff.title);

/** The new key for the app, from the link that opens it. */
export async function keyFrom(page: Page) {
  const link = page.getByRole("link", { name: m.setUpOpenApp });
  return new URL((await link.getAttribute("href"))!).searchParams.get("secret")!;
}

/** Presses a button that sends a code, and returns the code. */
export async function codeAfter(page: Page, email: string, send: string) {
  const after = codesTo(email);
  await button(page, send).click();
  return waitForCode(messages, email, { after });
}
