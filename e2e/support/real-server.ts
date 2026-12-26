import { randomInt, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { en } from "../../src/i18n/messages/en";
import { readSimulatedMessages, waitForCode } from "../../tests/support/simulated-messages";
import { button, enterCode, field, heading, m, register, type Details } from "./identity-pages";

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

/** Every local browser counts as one network, so repeated runs would reach its limits. */
export const forgetAttempts = () => asServer("delete from identity.attempts");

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

/** Registers and stops at the phone step. */
export async function registerUntilPhone(page: Page, details: Details & { email: string }) {
  await page.goto("/en/register");
  await register(page, details);
  await enterCode(page, await waitForCode(messages, details.email));
  await expect(heading(page)).toHaveText(m.phoneCodeTitle);
}

export async function verifyPhone(page: Page, phone: string) {
  const after = readSimulatedMessages(messages, international(phone)).length;
  await button(page, m.sendCode).click();
  await expect(field(page, m.code)).toBeVisible();
  await enterCode(page, await waitForCode(messages, international(phone), { after }));
}

export async function signOut(page: Page, shownName: string) {
  await button(page, shownName).click();
  await page.getByRole("menuitem", { name: en.action.signOut }).click();
  await expect(page.getByRole("link", { name: en.action.signIn })).toBeVisible();
}
