import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { readSimulatedMessages } from "../tests/support/simulated-messages";
import { alert, button, choose, field, giveDetails, heading, m, register } from "./support/identity-pages";
import { password } from "./support/identity-server";
import {
  allowNextAppCode,
  appCode,
  asAdministrator,
  codeAfter,
  forgetAttempts,
  hasRealServer,
  inNewBrowser,
  messages,
  newEmail,
  newPhone,
  newStudent,
  newSuperAdmin,
  passTenMinutes,
  shownName,
  signInAsNewStaff,
} from "./support/real-server";

// The whole of staff access, in the browsers of a Super admin and of the person it is about.
test.skip(!hasRealServer || !process.env.ADMIN_DATABASE_URL, "needs the local database and its administrator");
test.beforeAll(forgetAttempts);

const s = en.staff;
const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const kindsTo = (email: string) => readSimulatedMessages(messages, email).map(({ kind }) => kind);
/** Several people here have the same name, so a card is found by its email. */
const card = (page: Page, email: string) => page.getByRole("region").filter({ hasText: email });

async function fillInvitation(page: Page, email: string, workspace: string) {
  await button(page, s.invite).click();
  await field(page, m.email).fill(email);
  await page.getByText(workspace, { exact: true }).click();
  await field(page, s.reason).fill("Hired");
  await button(page, s.send).click();
}

async function setFirstPassword(page: Page, email: string) {
  await page.goto("/en/recover");
  await field(page, m.email).fill(email);
  await field(page, m.code).fill(await codeAfter(page, email, m.sendCode));
  await page.getByLabel(m.newPassword, { exact: true }).fill(password);
  await button(page, m.savePassword).click();
}

test("a Super admin invites a person, who joins, then changes and removes their access", async ({ page, browser, baseURL }) => {
  const admin = await newSuperAdmin(page);
  await expect(card(page, admin.email)).toContainText(s.self);
  const person = { email: newEmail(), phone: newPhone() };

  // After ten minutes the password and the app are asked for again, and nothing typed is lost.
  await passTenMinutes(admin.email);
  await allowNextAppCode(admin.email);
  await fillInvitation(page, person.email, en.workspace.tutor);
  await page.getByLabel(m.currentPassword, { exact: true }).fill(password);
  await button(page, m.continue).click();
  await field(page, m.secondStepCode).fill(appCode(admin.key));
  await button(page, m.continue).click();
  await expect(page.getByText(`An invitation was sent to ${person.email}.`)).toBeVisible();
  await expect(section(page, person.email)).toContainText(en.workspace.tutor);
  expect(kindsTo(person.email)).toEqual(["staffInvitation"]);

  const other = await inNewBrowser(browser, baseURL!);
  await setFirstPassword(other, person.email);
  await expect(other.getByRole("main").getByRole("link", { name: en.action.signIn })).toBeVisible();
  await signInAsNewStaff(other, "/en/sign-in", person);
  await other.getByText(m.acceptTerms).click();
  await button(other, m.continue).click();
  await giveDetails(other, person);
  await choose(other, m.nameOrder, m.firstNameFirst);
  await button(other, m.continue).click();
  await expect(other).toHaveURL(/\/en\/tutor$/);
  await other.goto("/en/student");
  await expect(heading(other)).toHaveText(en.error.forbidden.title);

  await page.reload();
  const member = card(page, person.email);
  await expect(member).toContainText(shownName);
  await member.getByRole("button").click();
  await page.getByText(en.workspace.tutor, { exact: true }).click();
  await page.getByText(en.workspace.finance, { exact: true }).click();
  await field(page, s.reason).fill("New job");
  await button(page, en.action.save).click();
  await expect(member).toContainText(en.workspace.finance);
  await expect(page.getByText(s.changed)).toBeVisible();
  await other.goto("/en/tutor");
  await expect(heading(other)).toHaveText(en.error.forbidden.title);
  await other.goto("/en/finance");
  await expect(heading(other)).toHaveText(en.workspace.finance);

  await member.getByRole("button").click();
  await field(page, s.reason).fill("Left");
  await button(page, s.removeAll).click();
  await expect(page.getByText(s.removed)).toBeFocused();
  await expect(member).toHaveCount(0);
  await other.reload();
  await expect(heading(other)).toHaveText(en.account.noWorkspaceTitle);
  await other.context().close();
});

test("an existing account waits for confirmation, and nobody but a Super admin can give access", async ({
  page,
  browser,
  baseURL,
}) => {
  await newSuperAdmin(page);
  const other = await inNewBrowser(browser, baseURL!);
  const student = await newStudent(other);

  // Asked from the student's own signed-in browser, past every page.
  const statuses = await other.evaluate(async (email) => {
    const send = async (method: string, path: string, body?: object) => {
      const reply = await fetch(`/api/v1/admin/staff${path}`, {
        method,
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        ...(body && { body: JSON.stringify(body) }),
      });
      return reply.status;
    };
    const id = crypto.randomUUID();
    return [
      await send("GET", ""),
      await send("POST", "/invitations", { email, workspaces: ["admin"], reason: "Mine", confirmExistingAccount: true }),
      await send("DELETE", `/invitations/${id}`),
      await send("PUT", `/${id}/workspaces`, { workspaces: ["admin"], version: 1, reason: "Mine" }),
    ];
  }, student.email);
  expect(statuses).toEqual([403, 403, 403, 403]);

  await fillInvitation(page, student.email, en.workspace.support);
  await expect(alert(page).filter({ hasText: `${shownName} already has an account` })).toBeVisible();
  await other.goto("/en/support-desk");
  await expect(heading(other)).toHaveText(en.error.forbidden.title);
  expect(kindsTo(student.email)).not.toContain("staffAccessGiven");

  await button(page, s.confirmExisting).click();
  // The form names the same email until it closes.
  await expect(button(page, s.confirmExisting)).toHaveCount(0);
  await expect(card(page, student.email)).toContainText(en.workspace.support);
  await expect.poll(() => kindsTo(student.email)).toContain("staffAccessGiven");
  await other.reload();
  await expect(other).toHaveURL(/\/en\/sign-in\?next=/);
  await signInAsNewStaff(other, "/en/support-desk", student);
  await giveDetails(other, student);
  await button(other, m.continue).click();
  await expect(heading(other)).toHaveText(en.workspace.support);
  await other.goto("/en/student");
  await expect(heading(other)).toHaveText(en.workspace.student);
  await other.context().close();
});

test("an unfinished registration never receives access, and a withdrawn invitation gives nothing", async ({
  page,
  browser,
  baseURL,
}) => {
  await newSuperAdmin(page);
  const email = newEmail();
  const other = await inNewBrowser(browser, baseURL!);
  await other.goto("/en/register");
  await register(other, { email, phone: newPhone() });
  await expect(field(other, m.code)).toBeVisible();

  // The page says invited, not that there is an account.
  await fillInvitation(page, email, en.workspace.finance);
  await expect(page.getByText(`An invitation was sent to ${email}.`)).toBeVisible();
  await expect.poll(() => asAdministrator("select from identity.registrations where email = $1", email)).toEqual([]);

  await button(page, `Withdraw the invitation to ${email}`).click();
  await expect(page.getByText(`The invitation to ${email} is withdrawn.`)).toBeFocused();
  const sent = kindsTo(email).length;
  await other.goto("/en/recover");
  await field(other, m.email).fill(email);
  await button(other, m.sendCode).click();
  await expect(field(other, m.code)).toBeVisible();
  await other.waitForTimeout(1000);
  expect(kindsTo(email)).toHaveLength(sent);
  expect(await asAdministrator("select from identity.users where email = $1", email)).toEqual([]);
  await other.context().close();
});
