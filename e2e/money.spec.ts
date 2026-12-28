import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleCourses } from "../tests/support/catalogue-examples";
import { exampleDispute, exampleRule, exampleSettlement } from "../tests/support/operations-examples";
import { button, choose, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const s = en.settlements;
const d = en.disputes;
const r = en.financeReport;
const e = en.earnings;
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });

test("Finance explains a difference, and only then accepts the statement", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  await page.goto("/en/finance/settlement");
  await expect(heading(page)).toHaveText(s.title);
  await expectAccessible(page);
  await page.getByRole("link", { name: exampleSettlement.reference }).click();
  await expect(heading(page)).toHaveText(exampleSettlement.reference);
  await expect(page.getByText(s.explainFirst)).toBeVisible();
  await expect(button(page, s.accept)).toHaveCount(0);
  await button(page, `${s.explain}: test_payment_2`).click();
  await field(page, s.explanation).fill("A payment made in the test mode of the company.");
  await button(page, s.explain).click();
  await expect(said(page, s.explained)).toBeVisible();
  await button(page, s.accept).click();
  await expectAccessible(page);
  await expect(page.getByText("The payout differs by HK$100")).toBeVisible();
  await confirmHeld(page, s.accept);
  await expect(field(page, s.note)).toHaveAttribute("aria-invalid", "true");
  await field(page, s.note).fill("It arrived in two parts.");
  site.identity.forgetConfirmations();
  await confirmHeld(page, s.accept);
  await proveIdentity(page);
  await expect(said(page, s.accepted)).toBeVisible();
  await expect(page.getByText("Accepted by Tai Man Chan")).toBeVisible();
  await expect(page.getByText("A payment made in the test mode of the company.")).toBeVisible();
  await expect(button(page, `${s.changeExplanation}: test_payment_2`)).toHaveCount(0);
});

test("a statement is uploaded once, and a wrong amount keeps what was typed", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  await page.goto("/en/finance/settlement");
  await page.locator('input[type="file"]').setInputFiles({ name: "january.csv", mimeType: "text/csv", buffer: Buffer.from("date,payment\n") });
  await expect(page.getByText(s.ready.replace("{name}", "january.csv"))).toBeVisible();
  await field(page, s.reference).fill("TEST-FEB");
  await field(page, s.payoutTyped).fill("a lot");
  await button(page, s.compare).click();
  await expect(field(page, s.payoutTyped)).toHaveAttribute("aria-invalid", "true");
  await expect(field(page, s.reference)).toHaveValue("TEST-FEB");
  await field(page, s.payoutTyped).fill("-12.50");
  await button(page, s.compare).click();
  await expect(said(page, "TEST-FEB is added.")).toBeVisible();
  expect(site.requestsTo("POST /settlements").at(-1)!.body).toMatchObject({ reference: "TEST-FEB", payoutCents: -1250 });
  await expect(page.getByRole("link", { name: "TEST-FEB" })).toBeVisible();
});

test("a dispute shows what we know and until when, takes notes, and is answered once", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  await page.goto("/en/finance/disputes?state=open");
  await page.getByRole("link").filter({ hasText: exampleDispute.order.number }).click();
  await expect(page.getByText(/^Answer by /)).toBeVisible();
  await expect(page.getByText(d.what.open)).toBeVisible();
  await button(page, d.addNote).click();
  await field(page, d.note).fill("The student said they lost their card.");
  await button(page, d.addNote).click();
  await expect(said(page, d.noteAdded)).toBeVisible();
  await expect(page.getByRole("list", { name: d.notes })).toContainText("lost their card");
  await button(page, d.send).click();
  await field(page, d.words).fill("The course was opened on the day of the payment.");
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await confirmHeld(page, d.send);
  await proveIdentity(page);
  await expect(said(page, d.sent)).toBeVisible();
  await expect(page.getByText(d.what.evidenceSent)).toBeVisible();
  await expect(button(page, d.send)).toHaveCount(0);
});

test("an answer to a dispute that the company did not confirm goes out again with the same words", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  await page.goto(`/en/finance/disputes/${exampleDispute.id}`);
  await button(page, d.send).click();
  await field(page, d.words).fill("Other words.");
  // Someone else sent an answer since, and the company did not reply.
  site.disputes[0]!.triedWords = "The course was opened on the day of the payment.";
  await confirmHeld(page, d.send);
  await expect(page.getByText(d.tried)).toBeVisible();
  await expect(page.getByText("The course was opened on the day of the payment.")).toBeVisible();
  await expect(field(page, d.words)).toHaveCount(0);
  await button(page, d.sendAgain).click();
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await confirmHeld(page, d.sendAgain);
  await proveIdentity(page);
  await expect(said(page, d.sent)).toBeVisible();
  await expect(page.getByText(d.what.evidenceSent)).toBeVisible();
});

test("the report shows other money, lost disputes and unknown fees as their own rows", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  Object.assign(site.financeReport.total, { disputedCents: 5000, otherCents: 700, feesCents: null });
  await page.goto("/en/finance/reports");
  await expect(page.getByRole("heading", { name: r.total })).toBeVisible();
  await expect(page.getByText(r.sums.disputedCents).first()).toBeVisible();
  await expect(page.getByText("HK$50").first()).toBeVisible();
  await expect(page.getByText("HK$7").first()).toBeVisible();
  await expect(page.getByText(r.feesUnknown).first()).toBeVisible();
  await expect(page.getByText(r.courseHelp)).toBeVisible();
  await expect(page.getByRole("region", { name: r.byCourse }).getByRole("rowheader")).toHaveCount(1);
  await expectAccessible(page);
  await page.getByLabel(en.period.from, { exact: true }).fill("2020-01-01");
  await expect(page.getByText(en.period.tooLong)).toBeVisible();
});

test("no earnings are shown until something is agreed, then a month is approved and marked as paid", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  await page.goto("/en/finance/earnings");
  await expect(page.getByText(e.nothingAgreed)).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("HK$");
  await page.getByRole("tab", { name: e.rules }).click();
  // The first rule for anyone.
  await expect(button(page, e.addRule)).toBeEnabled();

  // The only course is not chosen by itself, because a rule without one is for every course.
  site.courses = (locale) => exampleCourses(locale).slice(0, 1);
  await page.reload();
  await page.getByRole("tab", { name: e.rules }).click();
  await button(page, e.addRule).click();
  await expect(page.getByRole("button", { name: `${en.shared.none} ${e.course}` })).toBeVisible();
  await button(page, en.action.cancel).click();

  site.agreeEarnings(exampleRule);
  site.earnings[0]!.feesKnown = false;
  await page.reload();
  await expect(page.getByText(e.feesUnknown)).toBeVisible();
  await page.getByRole("tab", { name: e.rules }).click();
  await button(page, e.addRule).click();
  await choose(page, e.tutor, "Test Tutor");
  await field(page, e.sharePercent).fill("a lot");
  await page.getByLabel(e.startsOn).fill("2027-03-01");
  await field(page, e.reason).fill("Contract of 1 February");
  await confirmHeld(page, e.addRule);
  await expect(field(page, e.sharePercent)).toHaveAttribute("aria-invalid", "true");
  await field(page, e.sharePercent).fill("12.5");
  site.identity.forgetConfirmations();
  await confirmHeld(page, e.addRule);
  await proveIdentity(page);
  await expect(said(page, "The rule for Test Tutor is added.")).toBeVisible();
  expect(site.rules[0]).toMatchObject({ shareBasisPoints: 1250, startsOn: "2027-03-01" });
  await expectAccessible(page);

  await page.getByRole("tab", { name: e.months }).click();
  const month = "Test Tutor, January 2027";
  await button(page, `${e.actions.approve}: ${month}`).click();
  await expect(page.getByText("HK$617.60 for Test Tutor in January 2027. After this, the month is fixed.")).toBeVisible();
  await confirmHeld(page, e.actions.approve);
  await expect(said(page, "January 2027 is approved for Test Tutor.")).toBeVisible();
  await button(page, `${e.actions.markPaid}: ${month}`).click();
  await confirmHeld(page, e.actions.markPaid);
  await expect(said(page, "January 2027 is marked as paid for Test Tutor.")).toBeVisible();
});

test("a tutor reads their own months and can change nothing", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  await page.goto("/en/tutor/earnings");
  await expect(page.getByText(e.nothingAgreedTutor)).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("HK$");
  site.agreeEarnings(exampleRule);
  await page.reload();
  await expect(page.getByText("January 2027")).toBeVisible();
  await page.getByText(e.byCourse).click();
  await expect(page.getByRole("cell", { name: "50%" })).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(e.actions.approve) })).toHaveCount(0);
  await expectAccessible(page);
});

test("the pages in Chinese on a phone, and nobody else opens them", async ({ page, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  signedInAs("finance");
  for (const [address, title] of [
    ["settlement", zh.settlements.title],
    [`settlement/${exampleSettlement.id}`, exampleSettlement.reference],
    ["disputes", zh.disputes.title],
    [`disputes/${exampleDispute.id}`, zh.disputes.one.replace("{number}", exampleDispute.order.number)],
    ["reports", zh.financeReport.title],
    ["earnings", zh.earnings.title],
  ] as const) {
    await page.goto(`/zh-HK/finance/${address}`);
    await expect(heading(page)).toHaveText(title);
    await expectFits(page);
    await expectAccessible(page);
  }
});

test("a Super admin has no way into the money of Finance", async ({ page, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/finance/settlement");
  await expect(heading(page)).toHaveText(en.error.forbidden.title);
  await page.goto("/en/admin/settlement");
  await expect(heading(page)).toHaveText(en.error.notFound.title);
});
