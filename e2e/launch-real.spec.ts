import { randomInt, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { shopExport } from "../tests/support/shop-export";
import { button, choose, chooseExactly, confirmHeld, field, heading } from "./support/identity-pages";
import { playPaymentCompany, publishCourse } from "./support/real-course";
import { forgetAttempts, hasRealServer, inNewBrowser, newEmail, newStaff, newStaffAnywhere, newStudent } from "./support/real-server";
import { test } from "./support/real-test";

// Moving from the old shop, giving courses, and the launch, against the real server. The shop, the payment company and all people are made up.
const { ADMIN_DATABASE_URL, AUTH_SECRET, PAYMENTS_DATABASE_URL, LOCAL_FILES_DIR } = process.env;
test.skip(!hasRealServer || !ADMIN_DATABASE_URL || !AUTH_SECRET || !PAYMENTS_DATABASE_URL || !LOCAL_FILES_DIR, "needs the local database, its administrator, the payments login and a folder for files");
test.beforeAll(forgetAttempts);

const { migration: m, formerPurchases: f, giving: g, managedGroups: a, launch: l, siteHealth: h } = en;
const said = (page: Page, text: string | RegExp) => page.getByRole("main").getByRole("status").filter({ hasText: text });
const item = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });
/** Work in the background, which the page asks about by itself. */
const slow = { timeout: 30_000 };

/** A tutor and a Super admin, and a published course that opens at once. */
async function courseOnSale(tutor: Page, admin: Page) {
  await Promise.all([newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle), newStaff(admin, "admin", "/en/admin/course-approvals", en.courseEditor.approvalsTitle)]);
  return publishCourse(tutor, admin);
}

test("an order of the old shop is moved, compared and opened, and its student takes the course", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const [tutor, admin] = await Promise.all([1, 2].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page];
  const [{ title }, student] = await Promise.all([courseOnSale(tutor, admin), newStudent(page)]);
  const sku = `OLD-${randomUUID().slice(0, 8)}`;
  const id = String(randomInt(1_000_000, 1_000_000_000));
  const product = `Old course ${sku}`;

  await admin.goto("/en/admin/shopify-migration");
  await expect(heading(admin)).toHaveText(m.title);
  await expect(admin.getByText("made-up.myshopify.com")).toBeVisible();
  // The database may have one from before.
  const cutoff = admin.getByRole("button", { name: new RegExp(`^(${m.setCutoff}|${m.changeCutoff})$`) });
  await cutoff.click();
  await admin.getByLabel(m.cutoffTyped, { exact: true }).fill(`${new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)}T10:00`);
  await field(admin, m.reason).fill("The old shop closes then.");
  await cutoff.click();
  await expect(said(admin, m.cutoffSaved)).toBeVisible();
  await admin.locator('input[type="file"]').setInputFiles({ name: "orders_export.csv", mimeType: "text/csv", buffer: shopExport([{ id, email: student.email, lines: [{ name: product, sku }] }]) });
  await admin.waitForURL(/\/shopify-migration\/[0-9a-f-]{36}$/);
  const batch = admin.url();
  await expect(admin.getByText(m.stateHelp.checked)).toBeVisible(slow);

  await admin.goto("/en/admin/shopify-migration/products?state=waiting");
  await button(admin, `${m.match}: ${product}`).click();
  await admin.getByRole("button", { name: /Course$/ }).click();
  await admin.getByRole("option", { name: title.en }).click();
  await choose(admin, m.startOf, m.start.opened);
  await field(admin, m.days).fill("180");
  await button(admin, m.match).click();
  await expect(said(admin, `${product} is matched with`)).toBeVisible();

  await admin.goto(batch);
  await expect(admin.getByText(m.stateHelp.outdated)).toBeVisible();
  await button(admin, m.recheck).click();
  await expect(admin.getByText(m.stateHelp.checked)).toBeVisible(slow);
  await button(admin, "Import 1 order").click();
  await confirmHeld(admin, "Import 1 order");
  await expect(admin.getByText(m.stateHelp.imported)).toBeVisible(slow);

  // Nothing is given before the batch is opened.
  await page.goto("/en/student/my-courses");
  await expect(page.getByText(en.myCourses.none)).toBeVisible();
  await button(admin, m.open).click();
  const note = field(admin, m.openNote);
  if (await note.count()) await note.fill("Made up for a test.");
  await confirmHeld(admin, m.open);
  await expect(said(admin, m.done.open)).toBeVisible(slow);
  const report = admin.waitForEvent("download");
  await button(admin, m.report).click();
  expect((await report).suggestedFilename()).toMatch(/\.csv$/);

  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("heading", { name: f.title })).toBeVisible({ timeout: 3_000 });
  }).toPass(slow);
  await button(page, `${f.accept}: ${title.en}`).click();
  await expect(said(page, `Open now: ${title.en}`)).toBeVisible();
  await page.goto("/zh-HK/student/my-courses");
  await expect(page.getByRole("main").getByText(title["zh-HK"]).first()).toBeVisible();
});

test("a gift and a place in a group open the course for whoever accepts, and never for who paid", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const [tutor, admin, friend, member] = await Promise.all([1, 2, 3, 4].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page, Page, Page];
  const [{ title, slug }, , friendly, invited] = await Promise.all([courseOnSale(tutor, admin), newStudent(page), newStudent(friend), newStudent(member)]);
  const company = await playPaymentCompany(page, baseURL!);

  await page.goto(`/en/courses/${slug}`);
  await page.getByRole("link", { name: en.buying.forOthers }).click();
  await expect(heading(page)).toHaveText(g.title);
  const address = page.url();
  await chooseExactly(page, g.forWhom, g.kinds.gift);
  await button(page, g.seePrice).click();
  await field(page, g.email).fill(friendly.email);
  await page.getByRole("textbox", { name: g.message }).fill("Good luck!");
  await page.getByText(g.agree, { exact: true }).click();
  await page.getByRole("button", { name: /^Pay.*630/ }).click();
  expect(await company.arrive()).toMatchObject({ amountCents: 63_000 });
  await company.say("paid");
  await company.comeBack();
  await expect(page.getByText(en.payment.paidFor.gift)).toBeVisible();

  await friend.goto("/en/student/my-courses");
  await expect(friend.getByRole("list", { name: g.invitations })).toContainText("Good luck!");
  await button(friend, `${g.accept}: ${title.en}`).click();
  await expect(said(friend, `Open now: ${title.en}`)).toBeVisible();
  await page.goto("/en/student/my-courses");
  await expect(page.getByText(en.myCourses.none)).toBeVisible();
  await page.goto("/en/student/purchases");
  await expect(page.getByRole("list", { name: g.gifts })).toContainText(g.giftStates.accepted);

  await page.goto(address);
  await chooseExactly(page, g.forWhom, g.kinds.group);
  await field(page, g.places).fill("2");
  await button(page, g.seePrice).click();
  await field(page, g.groupName).fill("Made-up study group");
  await page.getByText(g.agree, { exact: true }).click();
  await page.getByRole("button", { name: /^Pay.*1,260/ }).click();
  expect(await company.arrive()).toMatchObject({ amountCents: 126_000 });
  await company.say("paid");
  await company.comeBack();
  await expect(page.getByText(en.payment.paidFor.group)).toBeVisible();
  await page.goto("/en/student/purchases");
  await page.getByRole("link", { name: "Made-up study group" }).click();
  const emails = page.getByRole("textbox", { name: g.emails });
  await emails.fill(`${invited.email}\n${newEmail()}\n${newEmail()}`);
  await button(page, g.sendInvitations).click();
  await expect(page.getByText("Not enough free places. 2 are left.")).toBeVisible();
  // The form goes to the wrong field first. Typing before that is faster than a person can be.
  await expect(emails).toBeFocused();
  await emails.pressSequentially(" ");
  await expect(page.getByText("Not enough free places. 2 are left.")).toHaveCount(0);
  await emails.fill(invited.email);
  await button(page, g.sendInvitations).click();
  await expect(said(page, "1 person is invited.")).toBeVisible();
  await member.goto("/zh-HK/student/my-courses");
  await button(member, `${zh.giving.accept}: ${title["zh-HK"]}`).click();
  await expect(member.getByRole("list", { name: zh.giving.invitations })).toHaveCount(0);
  await expect(member.getByRole("main").getByText(title["zh-HK"]).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 of 2 places used")).toBeVisible();
});

test("Finance adds a school's licence, and its places open only after the payment", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const [tutor, admin, finance] = await Promise.all([1, 2, 3].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page, Page];
  const [{ title }, teacher] = await Promise.all([courseOnSale(tutor, admin), newStudent(page), newStaffAnywhere(finance, "finance")]);
  const school = `Made-up School ${randomUUID().slice(0, 8)}`;
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  await finance.goto("/en/finance/group-orders");
  await expect(heading(finance)).toHaveText(a.title);
  await button(finance, a.addLicence).click();
  await field(finance, a.name).fill(school);
  await finance.getByRole("group", { name: a.courses }).locator("label").filter({ hasText: title.en }).click();
  await finance.getByRole("textbox", { name: /^Amount for all places/ }).fill("9000");
  await field(finance, a.places).fill("10");
  await field(finance, a.startsOn).fill(day(0));
  await field(finance, a.endsOn).fill(day(200));
  await field(finance, a.agreement).fill("MADE-UP-1");
  await field(finance, a.contactEmail).fill(teacher.email);
  await field(finance, a.reason).fill("Made up for a test.");
  await button(finance, a.saveLicence).click();
  await expect(said(finance, a.licenceAdded)).toBeVisible();
  await button(finance, `${a.confirmPayment}: ${school}`).click();
  await field(finance, a.bankReference).fill("MADE-UP-FPS");
  await confirmHeld(finance, a.confirmPayment);
  await expect(said(finance, a.paymentConfirmed)).toBeVisible();

  await page.goto("/en/student/purchases");
  await page.getByRole("link", { name: school }).click();
  await expect(heading(page)).toHaveText(school);
  await expect(page.getByText("0 of 10 places used")).toBeVisible();
});

test("a Super admin sees how the site is, tries an alert, and prepares the pilot", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const [tutor, admin] = await Promise.all([1, 2].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page];
  const [{ title }, pupil] = await Promise.all([courseOnSale(tutor, admin), newStudent(page)]);

  await admin.goto("/en/admin/site-health");
  await expect(admin.getByRole("list", { name: h.figures }).getByRole("listitem").filter({ hasText: h.measures.backupAge })).toContainText(h.unknown);
  await button(admin, h.drillAlert).click();
  await choose(admin, h.figure, h.measures.queueAge);
  await button(admin, h.drillAlert).click();
  await expect(said(admin, h.drilled)).toBeVisible();
  await choose(admin, h.addDrill, h.drillKinds.restore);
  await field(admin, h.minutesToReturn).fill("30");
  await field(admin, h.minutesOfLoss).fill("10");
  await chooseExactly(admin, h.result, h.passed);
  await field(admin, h.drillNote).fill("Made up for a test.");
  await button(admin, h.saveDrill).click();
  await expect(said(admin, h.drillSaved)).toBeVisible();

  await admin.goto("/en/admin/launch");
  await expect(heading(admin)).toHaveText(l.title);
  await expect(admin.getByRole("list", { name: l.blockersName })).toContainText(l.blockers.checksMissing);
  await expect(button(admin, l.goOn.pilot)).toHaveCount(0);
  await button(admin, l.addIssue).click();
  const fault = `Made-up fault ${randomUUID().slice(0, 8)}`;
  await field(admin, l.issueTitle).fill(fault);
  await field(admin, l.details).fill("Made up for a test.");
  await choose(admin, l.severity, l.severities.minor);
  await button(admin, l.addIssue).click();
  await expect(said(admin, /^Fault #\d+ is added/)).toBeVisible();
  await expect(item(admin, fault).first()).toBeVisible();

  // How many students there can be is part of what is written down. Another run may have left something.
  const scope = admin.getByRole("region", { name: l.scope, exact: true });
  await scope.getByRole("button", { name: new RegExp(`^(${l.addScope}|${l.changeScope})$`) }).click();
  await scope.getByRole("button", { name: new RegExp(`${l.course}$`) }).click();
  await admin.getByRole("option", { name: title.en }).click();
  await field(scope, l.maximumLearners).fill("500");
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  await field(scope, l.from).fill(day(7));
  await field(scope, l.to).fill(day(37));
  await field(scope, l.purpose).fill("Made up for a test.");
  await scope.getByRole("button", { name: new RegExp(`^(${l.addScope}|${l.changeScope})$`) }).click();
  await expect(said(admin, l.scopeSaved)).toBeVisible();
  await expect(scope).toContainText(title.en);

  const learners = admin.getByRole("region", { name: l.learners, exact: true });
  await button(admin, l.addLearner).click();
  await admin.getByRole("searchbox", { name: l.findLearner }).fill(pupil.email);
  await learners.getByRole("button", { name: l.learner }).last().click();
  await admin.getByRole("option", { name: pupil.email }).click();
  await button(admin, l.addLearner).click();
  await expect(said(admin, l.learnerAdded)).toBeVisible();
  await admin.goto("/zh-HK/admin/launch");
  await expect(heading(admin)).toHaveText(zh.launch.title);
  await expect(admin.getByRole("main")).toContainText(pupil.email);
  await admin.goto("/zh-HK/admin/site-health");
  await expect(admin.getByRole("list", { name: zh.siteHealth.figures })).toBeVisible();
});
