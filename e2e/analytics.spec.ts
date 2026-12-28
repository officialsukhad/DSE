import { expect } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleDispute } from "../tests/support/operations-examples";
import { choose, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const a = en.analytics;
const h = en.staffHome;

test("a Super admin reads figures by area, with what they mean and what is missing", async ({ page, site, signedInAs }) => {
  const days = [
    { day: "2027-01-04", value: 50 },
    { day: "2027-01-05", value: null },
  ];
  site.analytics.figures = [
    { key: "revenueCents", value: 128000, before: 64000, of: null, days: [{ day: "2027-01-05", value: 128000 }] },
    { key: "paymentSuccess", value: null, before: null, of: 12, days },
  ];
  signedInAs("admin");
  await page.goto("/en/admin/analytics");
  await expect(page.getByRole("tab")).toHaveText([a.area.overview, a.area.sales, a.area.learning, a.area.marketing, a.area.support]);
  await page.getByRole("tab", { name: a.area.sales }).click();
  const panel = page.getByRole("tabpanel");
  await expect(panel).toContainText("In the days before: HK$640.");
  await expect(panel).toContainText(en.shared.notEnough);
  await expect(panel).toContainText(`${a.meaning.paymentSuccess} Out of 12.`);
  await expect(panel).not.toContainText("0%");
  await expect(panel.getByRole("group", { name: a.byCourse })).toContainText(a.notShown);
  await choose(page, a.choose, a.figure.paymentSuccess);
  const chart = panel.getByRole("region", { name: `${a.byDay}: ${a.figure.paymentSuccess}` });
  await expect(chart.getByRole("cell")).toHaveText(["50%", en.shared.notEnough]);
  await expectAccessible(page);
  await page.getByRole("tab", { name: a.area.support }).click();
  await expect(panel).toContainText(en.supportReport.firstAnswer);
  expect(site.requestsTo("GET /support-report").length).toBeGreaterThan(0);
  await expectAccessible(page);
});

for (const [language, words] of [["en", en], ["zh-HK", zh]] as const) {
  test(`nothing moves on a phone when the figures arrive late, in ${language}`, async ({ page, signedInAs }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[])
          if (!entry.hadRecentInput) document.documentElement.dataset.shift = String(Number(document.documentElement.dataset.shift ?? 0) + entry.value);
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.route("**/api/v1/analytics?*", async (route) => {
      await new Promise((done) => setTimeout(done, 300));
      await route.fallback();
    });
    signedInAs("admin");
    await page.goto(`/${language}/admin/analytics`);
    await expect(page.getByRole("heading", { name: words.analytics.byDay })).toBeVisible();
    await expect(page.getByRole("heading", { name: words.analytics.files })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => Number(document.documentElement.dataset.shift ?? 0))).toBeLessThanOrEqual(0.02);
  });
}

test("Marketing sees only its own area, and Finance has no such page", async ({ page, site, signedInAs }) => {
  site.analytics.area = "marketing";
  signedInAs("marketing");
  await page.goto("/en/marketing/analytics");
  await expect(page.getByRole("region", { name: a.area.marketing })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: a.byDay })).toBeVisible();
  await page.goto("/en/finance/analytics");
  await expect(heading(page)).toHaveText(en.error.notFound.title);
  expect(site.requestsTo("GET /analytics").length).toBeGreaterThan(0);
});

test("the first page of a workspace shows what waits, and says so when nothing does", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  await page.goto("/en/finance");
  await expect(heading(page)).toHaveText(en.workspace.finance);
  const waiting = page.getByRole("list", { name: h.disputes });
  await expect(waiting.getByRole("link", { name: exampleDispute.order.number })).toHaveAttribute("href", `/en/finance/disputes/${exampleDispute.id}`);
  site.disputes = [];
  await page.reload();
  await expect(page.getByRole("region", { name: h.disputes })).toContainText(h.nothing);
  await page.getByRole("link", { name: `${h.all}: ${h.disputes}` }).click();
  await expect(heading(page)).toHaveText(en.disputes.title);
});

test("one list that cannot be read leaves the others", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  site.refuseNext("GET /disputes", "PROVIDER_UNAVAILABLE");
  await page.goto("/en/finance");
  const disputes = page.getByRole("region", { name: h.disputes });
  await expect(disputes.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("link", { name: `${h.all}: ${h.refunds}` })).toBeVisible();
  await disputes.getByRole("button", { name: en.action.tryAgain }).click();
  await expect(disputes.getByRole("link", { name: exampleDispute.order.number })).toBeVisible();
});

for (const [workspace, address] of [["tutor", "tutor"], ["admin", "admin"], ["finance", "finance"], ["marketing", "marketing"], ["support", "support-desk"], ["content", "content"], ["teachingAssistant", "teaching-assistant"]] as const) {
  test(`the first page of ${workspace} in both languages, on a phone`, async ({ page, signedInAs }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    signedInAs(workspace);
    for (const [language, words] of [["en", en], ["zh-HK", zh]] as const) {
      await page.goto(`/${language}/${address}`);
      await expect(heading(page)).toHaveText(words.workspace[workspace]);
      await expect(page.getByText(words.staffHome.intro[workspace])).toBeVisible();
      await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
      await expect(page.getByRole("main")).not.toContainText(words.a11y.loadingContent);
      await expectFits(page);
      await expectAccessible(page);
    }
  });
}
