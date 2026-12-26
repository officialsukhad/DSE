import { expect, test, type Page } from "@playwright/test";
import { staffWorkspaces, type StaffWorkspace } from "../src/contracts/staff";
import { workspaceSegments } from "../src/contracts/routes";
import { en } from "../src/i18n/messages/en";
import { readSimulatedMessages } from "../tests/support/simulated-messages";
import { button, field, giveDetails, heading, m } from "./support/identity-pages";
import { password } from "./support/identity-server";
import {
  forgetAttempts,
  giveOnly,
  hasRealServer,
  inNewBrowser,
  messages,
  newStudent,
  shownName,
  signInAsNewStaff,
  signInTo,
  type Person,
} from "./support/real-server";

// These run against the real server and database. CI runs them in its database job.
test.skip(!hasRealServer, "needs the local database and SIMULATED_MESSAGES_DIR");
test.beforeAll(forgetAttempts);

const a = en.account;
const parent = "Chan Siu Fong";
const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const menu = (page: Page, workspace: StaffWorkspace | "student") =>
  page.getByRole("navigation", { name: `${en.workspace[workspace]} menu` });

async function typeParent(page: Page) {
  await page.goto("/en/account");
  await button(page, a.addParent).click();
  await field(page, a.parentName).fill(parent);
  await field(page, m.phone).fill("0000 0001");
}

/** Ends every other session of this person from a second browser. */
async function signOutElsewhere(other: Page, person: Person) {
  await signInTo(other, "/en/account/security", person);
  await button(other, a.signOutOthers).click();
  await expect(section(other, a.devices).getByRole("listitem")).toHaveCount(1);
}

async function signInOnTop(page: Page, person: Person, first?: string) {
  const dialog = page.getByRole("dialog", { name: en.error.unauthenticated.title });
  await field(dialog, m.email).fill(person.email);
  await dialog.getByLabel(m.password, { exact: true }).fill(password);
  await button(dialog, en.action.signIn).click();
  await giveDetails(dialog, { phone: person.phone, ...(first && { first }) });
  await button(dialog, m.continue).click();
}

test("a session ended from another browser while typing resumes, and saves once", async ({ page, browser, baseURL }) => {
  const person = await newStudent(page);
  await typeParent(page);
  const other = await inNewBrowser(browser, baseURL!);
  await signOutElsewhere(other, person);

  await button(page, en.action.save).click();
  await signInOnTop(page, person);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(section(page, a.parent).getByText(a.saved)).toBeVisible();
  await expect(section(page, a.parent)).toContainText(parent);
  const told = readSimulatedMessages(messages, person.email).filter(({ kind }) => /parent/i.test(kind));
  expect(told).toHaveLength(1);
  await other.context().close();
});

test("another person who signs in after a session ended gets nothing that was typed", async ({ page, browser, baseURL }) => {
  const other = await inNewBrowser(browser, baseURL!);
  const second = await newStudent(other);
  const person = await newStudent(page);
  await typeParent(page);
  const third = await inNewBrowser(browser, baseURL!);
  await signOutElsewhere(third, person);

  await button(page, en.action.save).click();
  await signInOnTop(page, second);
  await expect(section(page, a.parent)).toContainText(a.parentNone);
  await expect(page.getByText(parent)).toHaveCount(0);
  await expect(section(page, a.email)).toContainText(second.email);
  await other.goto("/en/account");
  await expect(section(other, a.parent)).toContainText(a.parentNone);
  await Promise.all([other, third].map((one) => one.context().close()));
});

test("each staff role opens only its own workspace, and a change applies on the next request", async ({ page }) => {
  test.skip(!process.env.ADMIN_DATABASE_URL, "needs the administrator");
  const person = await newStudent(page);
  await giveOnly(person, ["tutor"]);
  await signInAsNewStaff(page, "/en/tutor", person);
  await giveDetails(page, person);
  await button(page, m.continue).click();
  await expect(page).toHaveURL(/\/en\/tutor$/);
  await expect(button(page, shownName)).toBeVisible();

  for (const [index, workspace] of staffWorkspaces.entries()) {
    const other = staffWorkspaces[(index + 1) % staffWorkspaces.length]!;
    await giveOnly(person, [workspace]);
    await page.goto(`/en/${workspaceSegments[workspace]}`);
    await expect(menu(page, workspace)).toBeVisible();
    await page.goto(`/en/${workspaceSegments[other]}`);
    await expect(heading(page)).toHaveText(en.error.forbidden.title);
    await expect(menu(page, other)).toHaveCount(0);
  }
  await giveOnly(person, []);
  await page.goto("/en/tutor");
  await expect(heading(page)).toHaveText(en.error.forbidden.title);
  await page.goto("/en/student");
  await expect(menu(page, "student")).toBeVisible();
});
