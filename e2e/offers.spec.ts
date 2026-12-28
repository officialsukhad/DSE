import { expect } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleSubscription, exampleSubscriptionPlan } from "../tests/support/operations-examples";
import { button, field, heading, proveIdentity } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const s = en.subscriptions;
const name = exampleSubscriptionPlan.title.en;

test("while both are off, no page and no menu mentions them, and nothing is asked", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/purchases");
  await expect(page.getByRole("list", { name: en.orders.title }).or(page.getByText(en.orders.none))).toBeVisible();
  await expect.poll(() => site.requestsTo("GET /offer-options").length).toBe(1);
  await expect(page.getByText(/subscri|invite a friend/i)).toHaveCount(0);
  expect(site.requestsTo("GET /subscriptions")).toHaveLength(0);
  expect(site.requestsTo("GET /referral")).toHaveLength(0);

  signedInAs("admin");
  await page.goto("/en/admin/subscriptions");
  await expect(page.getByText(s.off)).toBeVisible();
  await expect(page.getByRole("link", { name: en.nav.subscriptions })).toHaveCount(0);
  await expect(button(page, s.newPlan)).toHaveCount(0);
  await expectAccessible(page);
});

test("a student agrees to the renewal before paying, and cancels in one step", async ({ page, site, signedInAs }) => {
  site.offerOptions.subscriptions = true;
  signedInAs("student");
  await page.route("https://payments.example.test/**", (route) => route.fulfill({ body: "The payment company", contentType: "text/html" }));
  await page.goto("/en/student/purchases");
  await expect(page.getByText(s.renewal.month.replace("{price}", "HK$199"))).toBeVisible();
  await button(page, `${s.start}: ${name}`).click();
  await expect(page.getByText(s.agreeFirst)).toBeVisible();
  expect(site.requestsTo("POST /subscriptions")).toHaveLength(0);
  await page.getByLabel(s.agree).check({ force: true });
  // The price changed meanwhile, so the student has to agree again.
  Object.assign(site.plans[0]!, { version: 2, priceCents: 24900 });
  await button(page, `${s.start}: ${name}`).click();
  await expect(page.getByText("HK$249 a month")).toBeVisible();
  await expect(page.getByLabel(s.agree)).not.toBeChecked();
  await expectAccessible(page);
  await page.getByLabel(s.agree).check({ force: true });
  await button(page, `${s.start}: ${name}`).click();
  await expect(page).toHaveURL("https://payments.example.test/pay");

  site.subscriptions = [structuredClone(exampleSubscription)];
  await page.goto("/en/student/purchases");
  await button(page, `${s.cancel}: ${name}`).click();
  await expect(page.getByText(s.cancelHelp.replace("{day}", "5 February 2099"))).toBeVisible();
  await button(page, s.cancel).click();
  await expect(page.getByRole("status").filter({ hasText: "You keep your access until 5 February 2099." })).toBeVisible();
  await expect(page.getByText(s.states.ending, { exact: true })).toBeVisible();
  await expect(button(page, `${s.start}: ${name}`)).toHaveCount(0);
});

for (const [locale, words, now, afterwards] of [
  ["en", en, "It ends now, and nothing is charged.", "is cancelled."],
  ["zh-HK", zh, "訂閱會立即結束，也不會收費。", "已取消"],
] as const)
  test(`a subscription that a pause holds back says so, and ends at once when cancelled, in ${locale}`, async ({ page, site, signedInAs }) => {
    const w = words.subscriptions;
    site.offerOptions.subscriptions = true;
    site.subscriptions = [{ ...structuredClone(exampleSubscription), state: "held", renewsAt: null }];
    const title = exampleSubscription.plan.title[locale];
    await page.setViewportSize({ width: 320, height: 800 });
    signedInAs("student");
    await page.goto(`/${locale}/student/purchases`);
    await expect(page.getByText(w.states.held, { exact: true })).toBeVisible();
    await expect(page.getByText(w.heldHelp)).toBeVisible();
    await expectFits(page);
    await expectAccessible(page);
    await button(page, `${w.cancel}: ${title}`).click();
    await expect(page.getByText(now)).toBeVisible();
    await button(page, w.cancel).click();
    await expect(page.getByRole("status").filter({ hasText: afterwards })).toHaveText(w.cancelledNow.replace("{name}", title));
    await expect(page.getByText(w.states.ended, { exact: true })).toBeVisible();
    await expect(page.getByText(w.heldHelp)).toHaveCount(0);
  });

for (const [locale, words, day, over] of [
  ["en", en, "5 February 2099", "It will not renew. The paid time is over."],
  ["zh-HK", zh, "2099年2月5日", "訂閱不會再續期。已付款的時間已經結束。"],
] as const)
  test(`a subscription says why it has no day of renewal, and never names a day that is over, in ${locale}`, async ({ page, site, signedInAs }) => {
    const w = words.subscriptions;
    const title = exampleSubscription.plan.title[locale];
    site.offerOptions.subscriptions = true;
    site.subscriptions = [{ ...structuredClone(exampleSubscription), renewsAt: null }];
    await page.setViewportSize({ width: 320, height: 800 });
    signedInAs("student");
    await page.goto(`/${locale}/student/purchases`);
    const paused = page.getByText(w.pausedHelp.replace("{day}", day));
    await expect(paused).toBeVisible();
    await expectFits(page);
    await expectAccessible(page);
    // The money for the next period was asked for, and has not arrived yet.
    site.subscriptions = [{ ...structuredClone(exampleSubscription), paidUntil: "2026-02-05T02:00:00.000Z", renewsAt: null }];
    await page.reload();
    await button(page, `${w.cancel}: ${title}`).click();
    await expect(page.getByText(over)).toBeVisible();
    await expect(paused).toHaveCount(0);
    await button(page, w.cancel).click();
    await expect(page.getByRole("status").filter({ hasText: w.cancelledNow.replace("{name}", title) })).toBeVisible();
  });

test("a student sees their own code, and that it has no value in money", async ({ page, site, signedInAs }) => {
  site.offerOptions.referrals = true;
  signedInAs("student");
  await page.goto("/en/student/purchases");
  await expect(page.getByText("EXAMPLE1")).toBeVisible();
  await expect(page.getByText(en.referral.noMoney)).toBeVisible();
  await expect(page.getByText(s.own)).toHaveCount(0);
  await expectAccessible(page);
});

test("a Super admin adds a plan, offers it, and sees who subscribed", async ({ page, site, signedInAs }) => {
  site.offerOptions.subscriptions = true;
  site.plans = [];
  signedInAs("admin");
  await page.goto("/en/admin");
  await page.getByRole("link", { name: en.nav.subscriptions }).click();
  await expect(heading(page)).toHaveText(s.title);
  await button(page, s.newPlan).click();
  await button(page, s.save).click();
  await expect(field(page, s.priceTyped)).toHaveAttribute("aria-invalid", "true");
  for (const [label, text] of [[s.name, "Example plan"], [s.description, "Everything in two courses."]] as const)
    for (const language of ["en", "zh-HK"] as const) await page.locator(`[name="${label === s.name ? "title" : "description"}.${language}"]`).fill(text);
  await field(page, s.priceTyped).fill("199");
  await page.getByRole("button", { name: s.planCourses }).click();
  await page.getByRole("option").first().click();
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await button(page, s.save).click();
  await proveIdentity(page);
  await expect(page.getByRole("status").filter({ hasText: "Example plan is saved." })).toBeVisible();
  await expect(page.getByText(s.isClosed)).toBeVisible();
  await button(page, `${s.change}: Example plan`).click();
  await page.getByLabel(s.offer).check({ force: true });
  await button(page, s.save).click();
  await expect(page.getByText(s.isOpen, { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: s.people }).click();
  await expect(page.getByRole("link", { name: "Test Student" })).toBeVisible();
  await expectAccessible(page);
});

test("in Chinese on a phone", async ({ page, site, signedInAs }) => {
  site.offerOptions = { subscriptions: true, referrals: true };
  site.subscriptions = [structuredClone(exampleSubscription)];
  await page.setViewportSize({ width: 320, height: 800 });
  signedInAs("student");
  await page.goto("/zh-HK/student/purchases");
  await expect(page.getByText(zh.referral.noMoney)).toBeVisible();
  await expect(page.getByText("每月 HK$199").first()).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
  signedInAs("admin");
  await page.goto("/zh-HK/admin/subscriptions");
  await expect(page.getByText(zh.subscriptions.isOpen, { exact: true })).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
});
