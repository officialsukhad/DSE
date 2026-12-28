import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { examplePage } from "../tests/support/catalogue-examples";
import { button, choose, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });
const d = en.dataRequests;

test("a student chooses a drawing and a larger text, and the whole site follows", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  const p = en.preferences;
  await page.goto("/en/account");
  await choose(page, p.avatar, p.avatars.star);
  await choose(page, p.display.text, p.display.textChoices.large);
  await choose(page, p.display.contrast, p.display.contrastChoices.more);
  await choose(page, p.examYear, "2028");
  await expectAccessible(page);
  site.preferences.version = 9;
  const form = page.getByRole("region", { name: p.title });
  await button(form, p.save).click();
  await expect(form.getByText(p.changedElsewhere)).toBeVisible();
  await button(form, p.save).click();
  await expect(form.getByText(p.saved)).toBeVisible();
  expect(site.preferences).toMatchObject({ avatar: "star", academic: { examYear: 2028 }, display: { text: "large", contrast: "more" } });
  await page.goto("/en/courses");
  await expect(page.locator("html")).toHaveAttribute("data-text", "large");
  await expect(page.getByRole("banner").locator("[data-avatar=star]")).toBeVisible();
  await expectAccessible(page);
});

test("a student turns off emails about the community and sets quiet hours", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  const n = en.noticePreferences;
  await page.goto("/en/student/settings");
  await page.getByRole("link", { name: en.settings.noticesTitle }).click();
  await expect(heading(page)).toHaveText(n.title);
  await page.getByRole("group", { name: n.groups.community }).getByText(n.byEmail).click();
  await page.getByText(n.quietOn).click();
  await page.getByLabel(n.to, { exact: true }).fill("22:00");
  await expectAccessible(page);
  await button(page, en.action.save).click();
  await expect(page.getByText(n.sameTime)).toBeVisible();
  await page.getByLabel(n.to, { exact: true }).fill("07:30");
  await button(page, en.action.save).click();
  await expect(said(page, n.saved)).toBeVisible();
  expect(site.noticePreferences.quiet).toEqual({ from: "22:00", to: "07:30" });
  expect(site.noticePreferences.groups.find(({ group }) => group === "community")).toMatchObject({ onSite: true, byEmail: false });
});

test("a student asks for deletion, learns what stays, and takes it back", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/account");
  await page.getByRole("link", { name: en.account.ownDataAsk }).click();
  await expect(heading(page)).toHaveText(d.title);
  await button(page, d.start.deletion).click();
  await expect(page.getByText(d.fate.orders)).toBeVisible();
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await confirmHeld(page, d.start.deletion);
  await proveIdentity(page, false);
  await expect(said(page, /DATA-0100/)).toBeVisible();
  expect(site.ownDataRequests[0]!.message).toContain(d.keepsWords);
  expect(site.givenUp).toEqual([false]);
  const request = page.getByRole("list", { name: d.mine }).getByRole("listitem");
  await expect(request).toContainText(d.states.open);
  await expect(button(page, d.start.deletion)).toHaveCount(0);
  await request.getByRole("button", { name: d.withdraw }).click();
  await request.getByRole("button", { name: d.withdraw }).last().click();
  await expect(said(page, /DATA-0100 is withdrawn/)).toBeVisible();

  site.ownDataRequests = [{ ...site.ownDataRequests[0]!, kind: "deletion", state: "refused", answer: "An order is still open." }];
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/account/data");
  await expect(page.getByText(zh.dataRequests.accountStays)).toBeVisible();
  await expectAccessible(page);
  await expectFits(page);
});

test("a Super admin sees what stands in the way of a deletion, and opens the student", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const t = en.dataDesk;
  Object.assign(site.dataDesk[0]!, { actions: ["refuse"], givesUpAccess: true, blockedBy: ["openOrder", "paidAccess"] });
  await page.goto(`/en/admin/data-requests/${site.dataDesk[0]!.id}`);
  await expect(page.getByText(t.givesUp)).toBeVisible();
  await expect(page.getByText(t.blockers.openOrder)).toBeVisible();
  await expect(page.getByText(t.endAccessFirst)).toBeVisible();
  await expect(button(page, t.delete)).toHaveCount(0);
  await expectAccessible(page);
  await expect(page.getByRole("link", { name: "Test Student" })).toHaveAttribute("href", `/en/admin/students/${site.dataDesk[0]!.person.id}`);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/zh-HK/admin/data-requests/${site.dataDesk[0]!.id}`);
  await expect(page.getByText(zh.dataDesk.endAccessFirst)).toBeVisible();
  await expectFits(page);
});

test("a Super admin deletes an account only with its number, and decides about old records one by one", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const t = en.dataDesk;
  await page.goto("/en/admin/data-requests");
  await page.getByRole("link", { name: /DATA-0002/ }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByText(t.readFirst)).toBeVisible();
  await button(page, t.delete).click();
  await page.getByLabel("Type DATA-0002 to confirm").fill("DATA-0001");
  await field(page, t.answer).fill("Your account is deleted.");
  await expectAccessible(page);
  await confirmHeld(page, t.delete);
  expect(site.requestsTo(`POST /managed-data-requests/${site.dataDesk[0]!.id}/actions`)).toHaveLength(0);
  await page.getByLabel("Type DATA-0002 to confirm").fill("DATA-0002");
  site.refuseNext(`POST /managed-data-requests/${site.dataDesk[0]!.id}/actions`, "ACTION_FORBIDDEN");
  await confirmHeld(page, t.delete);
  await expect(page.getByText(t.cannotDelete)).toBeVisible();
  site.identity.forgetConfirmations();
  await confirmHeld(page, t.delete);
  await proveIdentity(page);
  await expect(said(page, t.deleted)).toBeVisible();
  expect(site.dataDesk[0]!.state).toBe("done");

  await page.goto("/en/admin/data-requests");
  await page.getByRole("tab", { name: t.yearly }).click();
  const record = page.getByRole("list", { name: t.yearly }).getByRole("listitem");
  await expect(record).toContainText("TEST-0007");
  await record.getByRole("button", { name: new RegExp(t.keepYear) }).click();
  await field(page, t.reason).fill("A question is still open.");
  await record.getByRole("button", { name: new RegExp(t.keepYear) }).click();
  await expect(said(page, /TEST-0007 stays/)).toBeVisible();
  await expect(record).toHaveCount(0);
});

test("a student reports a mistake once, and the tutor answers it without a name", async ({ page, site, signedInAs }) => {
  signedInAs("student", "tutor");
  const f = en.feedback;
  await page.goto("/en/account/feedback");
  await button(page, f.start.suggestion).click();
  await field(page, f.message.suggestion).fill("More examples, please.");
  site.loseNext("POST /feedback");
  await button(page, f.start.suggestion).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await button(page, f.start.suggestion).click();
  await expect(said(page, f.sent)).toBeVisible();
  expect(site.ownFeedback).toHaveLength(1);
  await expect(page.getByRole("list", { name: f.mine }).getByRole("listitem")).toContainText("More examples, please.");
  await expectAccessible(page);

  const s = en.staffFeedback;
  await page.goto("/en/tutor/feedback");
  const message = page.getByRole("list", { name: s.list }).getByRole("listitem");
  await expect(message).toContainText(s.noName);
  await expect(page.getByRole("row", { name: /Example course/ })).toContainText("4.5 out of 5");
  await expect(page.getByRole("row", { name: /New course/ })).toContainText(s.tooFew);
  await message.getByRole("button", { name: new RegExp(s.answer) }).click();
  await choose(page, s.result, f.states.done);
  await page.getByLabel(s.words).fill("Thank you, it is repaired.");
  await expectAccessible(page);
  await message.getByRole("button", { name: new RegExp(s.answer) }).click();
  await expect(said(page, s.answered)).toBeVisible();
  expect(site.feedbackDesk[0]).toMatchObject({ state: "done", answer: "Thank you, it is repaired." });
});

test("visitors see from when a policy changes", async ({ page, site }) => {
  site.pages = (locale) => (["terms", "refunds"] as const).map((key) => ({ ...examplePage(locale), key }));
  site.policyChanges = [{ key: "terms", title: "Terms of use", summary: "Refunds take five days.", announcedAt: "2027-01-05T02:00:00.000Z", startsAt: "2027-01-31T16:00:00.000Z" }];
  await page.goto("/en/policies/terms");
  const notice = page.getByRole("complementary", { name: en.policyChanges.title });
  await expect(notice).toContainText("a new version starts on 1 February 2027");
  await page.goto("/en/policies/refunds");
  await expect(heading(page)).toBeVisible();
  await expect(notice).toHaveCount(0);
});
