import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { signedInWorkspaces, workspaceSegments, type SignedInWorkspace } from "../src/contracts/routes";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { alert, button, defaultEmail as email, field, heading, m, signIn } from "./support/identity-pages";
import { goodCode, IdentityServer, password } from "./support/identity-server";
import { expectAccessible } from "./support/site-test";

const a = en.account;
const s = en.staff;
const shownName = "Tai Man Chan";

const test = base.extend<{ server: IdentityServer }>({
  server: async ({ context }, provide) => {
    const server = new IdentityServer();
    await server.attach(context);
    await provide(server);
  },
});

const isStaff = (workspaces: SignedInWorkspace[]) => workspaces.some((workspace) => workspace !== "student");
const accountWith = (server: IdentityServer, workspaces: SignedInWorkspace[], change = {}) =>
  server.addAccount({ email, workspaces, isStaff: isStaff(workspaces), hasSecondStep: isStaff(workspaces), ...change });

async function finishSignIn(page: Page, who = email) {
  await signIn(page, { email: who });
  await expect(heading(page)).not.toHaveText(m.signInTitle);
  if ((await heading(page).innerText()) === m.secondStepTitle) {
    await field(page, m.secondStepCode).fill(goodCode);
    await button(page, m.continue).click();
  }
}
async function openSignedIn(page: Page, address: string) {
  await page.goto(address);
  await finishSignIn(page);
  await expect(page).toHaveURL(new RegExp(`${address}$`));
}
const menu = (page: Page, workspace: SignedInWorkspace) =>
  page.getByRole("navigation", { name: `${en.workspace[workspace]} menu` });
/** The sign-in on top of a page. Nothing under it can be reached. */
async function signInOnTop(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.querySelector("main")?.closest("[inert], [aria-hidden=true]") !== null)).toBe(true);
  return dialog;
}
const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const passwordField = (page: Page | Locator, name: string) => page.getByLabel(name, { exact: true });

/** What each menu lists after the overview, in its order. */
const staffPages: Partial<Record<SignedInWorkspace, (keyof typeof en.nav)[]>> = {
  tutor: ["myCourses", "courseBuilder", "videoLibrary", "digitalNotes", "questionBank", "dailyGame", "mockTests", "assignments", "students", "performance", "announcements", "feedback", "escalations", "earnings", "settings"],
  admin: [
    "students",
    "tutors",
    "staff",
    "courses",
    "categories",
    "contentLibrary",
    "courseApprovals",
    "dailyGame",
    "referenceData",
    "orders",
    "payments",
    "refunds",
    "enrolments",
    "coupons",
    "campaigns",
    "banners",
    "announcements",
    "notifications",
    "supportTickets",
    "escalations",
    "moderation",
    "feedback",
    "analytics",
    "studentReviews",
    "shopifyMigration",
    "videoManagement",
    "website",
    "permissions",
    "auditLogs",
    "dataRequests",
    "integrations",
    "siteHealth",
    "launch",
    "systemSettings",
  ],
  finance: ["payments", "orders", "refunds", "settlement", "earnings", "reports", "disputes", "escalations"],
  marketing: ["campaigns", "banners", "coupons", "announcements", "analytics"],
  support: ["supportTickets", "moderation", "feedback", "students", "helpCentre", "analytics"],
  content: ["website", "insights", "faqs", "digitalNotes", "media", "review", "dailyGame", "referenceData", "feedback", "banners", "studentReviews"],
};

for (const workspace of signedInWorkspaces) {
  test(`${workspace} opens at sign-in with its own menu, and every other workspace is refused`, async ({ page, server }) => {
    accountWith(server, [workspace]);
    await page.goto("/en/sign-in");
    await finishSignIn(page);
    await expect(page).toHaveURL(new RegExp(`/en/${workspaceSegments[workspace]}$`));
    await expect(heading(page)).toHaveText(workspace === "student" ? en.home.title : en.workspace[workspace]);
    const links = menu(page, workspace).getByRole("link");
    await expect(links).toHaveText(
      workspace === "student"
        ? [en.nav.home, en.nav.myCourses, en.nav.exploreCourses, en.nav.studyPlanner, en.nav.practice, en.nav.dailyGame, en.nav.mockTests, en.nav.assignments, en.nav.writingStudio, en.nav.digitalNotes, en.nav.notebook, en.nav.flashcards, en.nav.mistakeBook, en.nav.performance, en.nav.examCalendar, en.nav.jupasPlanner, en.nav.savedResources, en.nav.community, en.nav.purchases, en.nav.notifications, en.nav.helpCentre, en.nav.settings, en.nav.certificates]
        : [en.nav.overview, ...(staffPages[workspace] ?? []).map((page) => en.nav[page])],
    );
    await expect(button(page, en.workspacePage.switch)).toHaveCount(0);

    const other = workspace === "admin" ? "finance" : "admin";
    for (const address of [workspaceSegments[other], ...(workspace === "admin" ? [] : ["admin/staff"])]) {
      await page.goto(`/en/${address}`);
      await expect(heading(page)).toHaveText(en.error.forbidden.title);
      await expect(menu(page, other)).toHaveCount(0);
    }
    expect(server.requestsTo("/admin/staff")).toEqual([]);
    await page.getByRole("main").getByRole("link").click();
    await expect(heading(page)).toHaveText(workspace === "student" ? en.home.title : en.workspace[workspace]);
  });
}

test("two workspaces switch, in the page and from the header", async ({ page, server }) => {
  accountWith(server, ["tutor", "content"]);
  await openSignedIn(page, "/en/tutor");
  await button(page, en.workspacePage.switch).click();
  await expect(page.getByRole("menuitem")).toHaveText([en.workspace.content]);
  await page.getByRole("menuitem").click();
  await expect(page).toHaveURL(/\/en\/content$/);
  await expect(menu(page, "content")).toBeVisible();
  await button(page, shownName).click();
  await page.getByRole("menuitem", { name: "Tutor workspace" }).click();
  await expect(page).toHaveURL(/\/en\/tutor$/);
});

test("someone without a workspace is told so, and an unknown address is not found", async ({ page, server }) => {
  accountWith(server, []);
  await page.goto("/en/sign-in");
  await finishSignIn(page);
  await expect(page).toHaveURL(/\/en\/account$/);
  await expect(page.getByText(a.noWorkspaceTitle)).toBeVisible();
  await page.goto("/en/tutor");
  await expect(heading(page)).toHaveText(a.noWorkspaceTitle);
  expect((await page.goto("/en/nothing-here"))?.status()).toBe(404);
  await expect(heading(page)).toHaveText(en.error.notFound.title);
  expect((await page.goto("/en/tutor/staff"))?.status()).toBe(404);
});

test("a role removed while a page is open is refused on the next request", async ({ page, server }) => {
  const account = accountWith(server, ["student", "admin"]);
  await openSignedIn(page, "/en/admin/staff");
  await button(page, s.invite).click();
  await field(page, m.email).fill("new@example.invalid");
  await page.getByText(en.workspace.tutor, { exact: true }).click();
  await field(page, s.reason).fill("Hired");
  server.setAccess(account, []);
  await button(page, s.send).click();
  await expect(heading(page)).toHaveText(en.error.forbidden.title);
  await expect(menu(page, "admin")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Student workspace" })).toBeVisible();
  expect(server.invitations).toEqual([]);
});

test("a Super admin invites, changes and removes staff", async ({ page, server }) => {
  accountWith(server, ["admin"]);
  await openSignedIn(page, "/en/admin/staff");
  await expect(section(page, shownName)).toContainText(s.self);
  await expect(button(page, `Change access for ${shownName}`)).toHaveCount(0);
  server.forgetConfirmations();

  await button(page, s.invite).click();
  await button(page, s.send).click();
  await expect(page.getByText(s.chooseOne)).toBeVisible();
  await expect(field(page, m.email)).toBeFocused();
  await field(page, m.email).fill(email);
  await page.getByText(en.workspace.tutor, { exact: true }).click();
  await field(page, s.reason).fill("Hired");
  await button(page, s.send).click();
  await passwordField(page, m.currentPassword).fill(password);
  await button(page, m.continue).click();
  await field(page, m.secondStepCode).fill(goodCode);
  await button(page, m.continue).click();
  await expect(page.getByText(s.ownEmail)).toBeVisible();

  await field(page, m.email).fill("new@example.invalid");
  await button(page, s.send).click();
  await expect(page.getByText("An invitation was sent to new@example.invalid.")).toBeVisible();
  const invitation = section(page, "new@example.invalid");
  await expect(invitation).toContainText("January 2, 2027");
  await button(page, "Withdraw the invitation to new@example.invalid").click();
  await expect(invitation).toHaveCount(0);
  await expect(page.getByText("The invitation to new@example.invalid is withdrawn.")).toBeFocused();

  // An existing account gets nothing until the Super admin has seen whose it is.
  const known = server.addAccount({ email: "known@example.invalid", firstName: "Siu Ming" });
  await button(page, s.invite).click();
  await field(page, m.email).fill(known.email);
  await page.getByText(en.workspace.tutor, { exact: true }).click();
  await field(page, s.reason).fill("Hired");
  await button(page, s.send).click();
  await expect(alert(page).filter({ hasText: "Siu Ming Chan already has an account" })).toBeVisible();
  expect(known.isStaff).toBe(false);
  await button(page, s.confirmExisting).click();
  const member = section(page, "Siu Ming Chan");
  await expect(member).toContainText(en.workspace.tutor);
  expect(known.workspaces).toEqual(["student", "tutor"]);

  await button(page, "Change access for Siu Ming Chan").click();
  await page.getByText(en.workspace.tutor, { exact: true }).click();
  await field(page, s.reason).fill("New job");
  await button(page, en.action.save).click();
  await expect(page.getByText(s.chooseOneOrRemove)).toBeVisible();
  await page.getByText(en.workspace.finance, { exact: true }).click();
  await button(page, en.action.save).click();
  await expect(member).toContainText(en.workspace.finance);
  await expect(member.getByText(s.changed)).toBeVisible();

  // Someone else changes the same person first.
  await button(page, "Change access for Siu Ming Chan").click();
  server.setAccess(known, ["support"]);
  await field(page, s.reason).fill("Left");
  await button(page, s.removeAll).click();
  await expect(member.getByText(s.changedMeanwhile)).toBeVisible();
  await expect(member).toContainText(en.workspace.support);
  await button(page, "Change access for Siu Ming Chan").click();
  await field(page, s.reason).fill("Left");
  await button(page, s.removeAll).click();
  await expect(member).toHaveCount(0);
  await expect(page.getByText(s.removed)).toBeFocused();
  expect(known.workspaces).toEqual(["student"]);

  // Someone else removes a person first.
  server.setAccess(known, ["tutor"]);
  await page.reload();
  await button(page, "Change access for Siu Ming Chan").click();
  server.setAccess(known, []);
  await field(page, s.reason).fill("Left");
  await button(page, s.removeAll).click();
  await expect(member).toHaveCount(0);
  await expect(page.getByText(s.changedMeanwhile)).toBeFocused();
});

test("a session that ends while typing asks for sign-in on top, then saves with the same key", async ({ page, server, context }) => {
  accountWith(server, ["admin"]);
  await openSignedIn(page, "/en/admin/staff");
  await button(page, s.invite).click();
  await field(page, m.email).fill("new@example.invalid");
  await page.getByText(en.workspace.tutor, { exact: true }).click();
  await field(page, s.reason).fill("Hired");
  server.endSession(context);
  await button(page, s.send).click();

  const dialog = page.getByRole("dialog", { name: en.error.unauthenticated.title });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await signInOnTop(page);
  await field(dialog, m.email).fill(email);
  await passwordField(dialog, m.password).fill(password);
  await dialog.getByRole("button", { name: en.action.signIn }).click();
  await field(dialog, m.secondStepCode).fill(goodCode);
  await button(dialog, m.continue).click();

  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("An invitation was sent to new@example.invalid.")).toBeVisible();
  const keys = server.requestsTo("/admin/staff/invitations").map(({ key }) => key);
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(1);
  expect(server.invitations).toHaveLength(1);
});

test("someone else signing in after a session ended never gets what was typed", async ({ page, server, context }) => {
  server.addAccount({ email });
  const second = server.addAccount({ email: "second@example.invalid", firstName: "Siu Ming" });
  await openSignedIn(page, "/en/account");
  await button(page, a.addParent).click();
  await field(page, a.parentName).fill("Chan Siu Fong");
  await field(page, m.phone).fill("0000 0001");
  server.endSession(context);
  await button(page, en.action.save).click();
  const dialog = await signInOnTop(page);
  await field(dialog, m.email).fill(second.email);
  await passwordField(dialog, m.password).fill(password);
  await button(dialog, en.action.signIn).click();
  await expect(button(page, "Siu Ming Chan")).toBeVisible();
  await expect(section(page, a.parent)).toContainText(a.parentNone);
  await expect(page.getByText("Chan Siu Fong")).toHaveCount(0);
  expect(second.parentContact).toBeNull();
});

test("typed text stays under the sign-in for the same person, and leaving discards it", async ({ page, server, context }) => {
  server.addAccount({ email });
  await openSignedIn(page, "/en/account");
  await button(page, a.changePerson).click();
  await field(page, m.firstName).fill("Siu Ming");
  server.endSession(context);
  // Looking at the page again is enough to notice.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const dialog = await signInOnTop(page);
  await field(dialog, m.email).fill(email);
  await passwordField(dialog, m.password).fill(password);
  await button(dialog, en.action.signIn).click();
  await expect(dialog).toHaveCount(0);
  await expect(field(page, m.firstName)).toHaveValue("Siu Ming");

  server.endSession(context);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await button(page, m.leaveUnsaved).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByRole("link", { name: en.action.signIn })).toBeVisible();
});

for (const [locale, w] of [["en", en], ["zh-HK", zhHK]] as const) {
  test(`@a11y ${locale} workspace and staff pages pass axe and fit 320 px, by keyboard`, async ({ page, server, context }) => {
    accountWith(server, ["admin", "tutor"]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 800 });
    const check = async () => {
      await expectAccessible(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    };
    const signInAgain = async (on: Page | Locator) => {
      await field(on, w.identity.email).fill(email);
      await passwordField(on, w.identity.password).fill(password);
      await page.keyboard.press("Enter");
      await field(on, w.identity.secondStepCode).fill(goodCode);
      await page.keyboard.press("Enter");
    };
    await page.goto(`/${locale}/admin`);
    await signInAgain(page);
    await expect(heading(page)).toHaveText(w.workspace.admin);
    await check();
    const menuName = w.workspacePage.menu.replace("{workspace}", w.workspace.admin);
    await button(page, menuName).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").getByRole("link", { name: w.nav.staff }).focus();
    await page.keyboard.press("Enter");
    await expect(heading(page)).toHaveText(w.staff.title);
    await button(page, w.staff.invite).focus();
    await page.keyboard.press("Enter");
    await expect(field(page, w.identity.email)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText(w.staff.chooseOne)).toBeVisible();
    await check();
    server.endSession(context);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const dialog = await signInOnTop(page);
    await check();
    await signInAgain(dialog);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto(`/${locale}/finance`);
    await expect(heading(page)).toHaveText(w.error.forbidden.title);
    await check();
  });
}
