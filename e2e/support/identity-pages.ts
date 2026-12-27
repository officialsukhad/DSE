import type { Locator, Page } from "@playwright/test";
import { en } from "../../src/i18n/messages/en";
import { goodCode, password } from "./identity-server";

/** The person most tests use. */
export const defaultEmail = "student@example.invalid";

export const m = en.identity;
/** The page, or the dialog on top of it. */
type Scope = Page | Locator;
export const heading = (page: Scope) => page.getByRole("heading", { level: 1 });
export const field = (page: Scope, name: string) => page.getByRole("textbox", { name, exact: true });
export const button = (page: Scope, name: string) => page.getByRole("button", { name, exact: true });
/** The alert Next.js uses for its own announcements is left out. */
export const alert = (page: Page) => page.getByRole("main").getByRole("alert").filter({ hasText: /./ });

export async function signIn(page: Page, change: { email?: string; password?: string } = {}) {
  await field(page, m.email).fill(change.email ?? defaultEmail);
  await page.getByLabel(m.password, { exact: true }).fill(change.password ?? password);
  await page.getByRole("main").getByRole("button", { name: en.action.signIn }).click();
}

export async function giveDetails(page: Scope, { first = "Tai Man", last = "Chan" as string | null, phone = "0000 0000" } = {}) {
  await field(page, m.firstName).fill(first);
  if (last === null) await page.getByText(m.oneName).click();
  else await field(page, m.lastName).fill(last);
  await field(page, m.phone).fill(phone);
}

export async function choose(page: Page, select: string, option: string) {
  await page.getByRole("button", { name: select }).click();
  await page.getByRole("option", { name: option }).click();
}

/** For an option whose name is also the start of another one. */
export async function chooseExactly(page: Page, select: string, option: string) {
  await page.getByRole("button", { name: select }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** Answers the question of a button that is held to confirm. Holding itself is tried in `controls.spec.ts`. */
export async function confirmHeld(page: Page, action: string) {
  await button(page, `Hold to confirm: ${action}`).press("Enter");
  await page.getByRole("alertdialog").getByRole("button", { name: action, exact: true }).click();
}

export type Details = Parameters<typeof giveDetails>[1] & { email?: string };

export async function register(page: Page, details: Details = {}) {
  await giveDetails(page, details);
  if (details.last !== null) await choose(page, m.nameOrder, m.firstNameFirst);
  await field(page, m.email).fill(details.email ?? defaultEmail);
  await page.getByLabel(m.password, { exact: true }).fill(password);
  await page.getByText(m.acceptTerms).click();
  await button(page, m.registerAction).click();
}

export async function enterCode(page: Page, code = goodCode) {
  await field(page, m.code).fill(code);
  await button(page, m.confirmCode).click();
}

/** Answers the questions before a sensitive change. Staff are asked for their second step as well. */
export async function proveIdentity(page: Page, isStaff = true) {
  await page.getByLabel(m.currentPassword, { exact: true }).fill(password);
  await button(page, m.continue).click();
  if (!isStaff) return;
  await field(page, m.secondStepCode).fill(goodCode);
  await button(page, m.continue).click();
}
