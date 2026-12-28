import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { exampleBatch, exampleFormerPurchase, launchIds } from "../tests/support/launch-examples";
import { button, choose, chooseExactly, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { goodCode } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const m = en.migration;
const f = en.formerPurchases;
const said = (page: Page, text: string) => page.getByRole("main").getByRole("status").filter({ hasText: text });
const item = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });
const batchAddress = `/en/admin/shopify-migration/${exampleBatch.id}`;
/** Staff are asked for it once, before the first sensitive change. */
async function giveSecondStep(page: Page) {
  await field(page, en.identity.secondStepCode).fill(goodCode);
  await button(page, en.identity.continue).click();
}
const reason = "The parent told us by phone.";

test("a file of orders becomes a batch, which is checked and then imported", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin");
  await page.getByRole("link", { name: en.nav.shopifyMigration }).click();
  await expect(heading(page)).toHaveText(m.title);
  await expect(page.getByText(m.rehearsal)).toBeVisible();
  await expect(page.getByText("example-shop.myshopify.com")).toBeVisible();
  await expect(page.getByText(m.noBatches)).toBeVisible();
  await expect(button(page, m.addFromShop)).toHaveCount(0);
  await expectAccessible(page);
  await page.locator('input[type="file"]').setInputFiles({ name: "orders_export.csv", mimeType: "text/csv", buffer: Buffer.from("Name,Email\n#1001,a@example.test\n") });
  await expect(heading(page)).toHaveText(exampleBatch.reference);
  await expect(page.getByText(m.stateHelp.checking)).toBeVisible();
  // It looks again by itself.
  await expect(page.getByText(m.stateHelp.checked)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("cell", { name: /HKD\s1,890\.00/ })).toBeVisible();
  await expectAccessible(page);

  site.identity.forgetConfirmations();
  await button(page, "Import 1 order").click();
  await confirmHeld(page, "Import 1 order");
  await proveIdentity(page);
  await expect(page.getByText(m.stateHelp.importing)).toBeVisible();
  await expect(page.getByText(m.stateHelp.imported)).toBeVisible({ timeout: 10_000 });
  const id = site.batches[0]!.id;
  expect(site.requestsTo(`POST /migration-batches/${id}/import`).at(-1)!.body).toMatchObject({ hash: exampleBatch.hash });
});

test("the last moment is typed in Hong Kong time, with a reason", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin/shopify-migration");
  await button(page, m.changeCutoff).click();
  await expect(page.getByLabel(m.cutoffTyped, { exact: true })).toHaveValue("2027-02-01T10:00");
  await page.getByLabel(m.cutoffTyped, { exact: true }).fill("2027-03-01T00:30");
  await button(page, m.changeCutoff).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, m.reason).fill("The shop closes then.");
  site.refuseNext("PUT /migration/cutoff", "ACTION_FORBIDDEN");
  await button(page, m.changeCutoff).click();
  await expect(page.getByText(m.importRuns)).toBeVisible();
  await button(page, m.changeCutoff).click();
  await giveSecondStep(page);
  await expect(said(page, m.cutoffSaved)).toBeVisible();
  expect(site.migration.cutoffAt).toBe("2027-02-28T16:30:00.000Z");
});

test("a product is matched with a course, or left out", async ({ page, site, signedInAs }) => {
  site.addCourse(algebraDraft, { working: null, live: { number: 1, state: "published", since: "2026-12-01T00:00:00.000Z", content: algebraDraft } });
  signedInAs("admin");
  await page.goto("/en/admin/shopify-migration/products?state=waiting");
  const product = item(page, "Algebra notes");
  await expect(product).toBeVisible();
  await expect(item(page, "Algebra for S6")).toHaveCount(0);
  await button(page, `${m.match}: Algebra notes`).click();
  await button(page, m.match).click();
  // Nothing is suggested.
  await expect(page.getByText(en.form.required)).toHaveCount(3);
  await expectAccessible(page);
  await page.getByRole("button", { name: /Course$/ }).click();
  await page.getByRole("option", { name: algebraDraft.title.en! }).click();
  await choose(page, m.startOf, m.start.opened);
  await field(page, m.days).fill("0");
  await button(page, m.match).click();
  expect(site.products[0]!.state).toBe("waiting");
  await field(page, m.days).fill("180");
  site.refuseNext(`PUT /migration-products/${launchIds.secondProduct}`, "ACTION_FORBIDDEN");
  await button(page, m.match).click();
  await expect(page.getByText(m.cannotMatch)).toBeVisible();
  await button(page, m.match).click();
  await expect(said(page, "Algebra notes is matched with")).toBeVisible();
  expect(site.products[0]).toMatchObject({ state: "matched", access: { start: "opened", days: 180 } });

  site.products[0]!.version = 9;
  await button(page, `${m.ignore}: Algebra notes`).click();
  await field(page, m.reason).fill("Only a printed book.");
  await button(page, m.ignore).click();
  await expect(said(page, en.shared.changedElsewhere)).toBeVisible();
});

test("staff decide who an order of a parent is for", async ({ page, site, signedInAs }) => {
  site.batches = [structuredClone(exampleBatch)];
  signedInAs("admin");
  await page.goto(`${batchAddress}?outcome=needsDecision`);
  const order = item(page, "#1002").first();
  await expect(order).toContainText(m.exceptions.buyerNotLearner);
  await expect(item(page, "#1001")).toHaveCount(0);
  await button(page, `${m.decide}: #1002`).click();
  await button(page, m.saveDecision).click();
  await expect(page.getByText(en.form.required)).toHaveCount(2);
  await chooseExactly(page, m.decision, m.decisions.invite);
  await field(page, m.email).fill("not an email");
  await field(page, m.reason).fill(reason);
  await button(page, m.saveDecision).click();
  await expect(page.getByText(en.form.invalidFormat)).toBeVisible();
  await chooseExactly(page, m.decision, m.decisions.learner);
  await page.getByRole("searchbox", { name: m.findLearner }).fill("pupil");
  await choose(page, m.learner, "pupil@example.test");
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await button(page, m.saveDecision).click();
  await proveIdentity(page);
  await expect(said(page, m.decisionSaved)).toBeVisible();
  await expect(order).toContainText("For Test Pupil");
  expect(site.formerOrders[1]!.decision).toEqual({ kind: "learner", learnerId: "00000000-0000-4000-8000-000000009601" });
  // The batch has to be checked again, and the list stays where it is.
  await expect(page.getByText(m.stateHelp.outdated)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Import/ })).toHaveCount(0);
  await expect(said(page, m.decisionSaved)).toBeVisible();
  await button(page, m.recheck).click();
  await expect(page.getByText(m.stateHelp.checked)).toBeVisible({ timeout: 10_000 });
});

test("nothing opens before every difference is explained, and a batch can be taken back", async ({ page, site, signedInAs }) => {
  const counts = { ...exampleBatch.counts, ready: 0, imported: 1 };
  site.batches = [{ ...structuredClone(exampleBatch), state: "imported", counts, importedAt: exampleBatch.createdAt, actions: ["open", "reverse"] }];
  signedInAs("admin");
  await page.goto(batchAddress);
  await expect(page.getByText(m.differs)).toBeVisible();
  await expect(page.getByText(m.explainFirst)).toBeVisible();
  await expect(button(page, m.open)).toHaveCount(0);
  await expectAccessible(page);
  await button(page, `${m.explain}: #1001`).click();
  await field(page, m.explanation).fill("One day more, because of the time zone.");
  await button(page, m.explain).click();
  await expect(said(page, m.explained)).toBeVisible();
  await button(page, m.open).click();
  await expect(page.getByText(m.openRehearsal)).toBeVisible();
  await confirmHeld(page, m.open);
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, m.openNote).fill("Only one day.");
  await confirmHeld(page, m.open);
  await giveSecondStep(page);
  await expect(said(page, m.done.open)).toBeVisible();

  const download = page.waitForEvent("download");
  await button(page, m.report).click();
  expect((await download).suggestedFilename()).toBe(`${exampleBatch.reference}.csv`);

  await page.getByText(m.seeReversal).click();
  await expect(page.getByText(`Order #1001: ${m.keptWhy.extendedHere}`)).toBeVisible();
  await button(page, m.reverse).click();
  await field(page, m.reason).fill("The wrong file.");
  await confirmHeld(page, m.reverse);
  await expect(page.getByText(m.stateHelp.reversed)).toBeVisible({ timeout: 10_000 });
});

test("a student accepts what waits from the former shop, once", async ({ page, site, signedInAs }) => {
  const second = { ...structuredClone(exampleFormerPurchase), id: launchIds.formerOrder };
  const expired = { ...structuredClone(exampleFormerPurchase), id: launchIds.parentOrder, state: "expired" as const };
  site.formerPurchases = [structuredClone(exampleFormerPurchase), second, expired];
  signedInAs("student");
  await page.goto("/en/student/my-courses");
  await expect(page.getByRole("heading", { name: f.title })).toBeVisible();
  await expect(page.getByText(f.expired)).toBeVisible();
  await expectAccessible(page);
  const accept = page.getByRole("button", { name: `${f.accept}: Example title` });
  const path = `POST /former-purchases/${launchIds.formerPurchase}/answer`;
  site.loseNext(path);
  await accept.first().click();
  await expect(page.getByRole("alert").filter({ hasText: en.error.timeout.title })).toBeVisible();
  const reads = site.requestsTo("GET /my-courses").length;
  await accept.first().click();
  await expect(said(page, "Open now: Example title")).toBeVisible();
  const [first, again] = site.requestsTo(path);
  expect(again!.key).toBe(first!.key);
  await expect.poll(() => site.requestsTo("GET /my-courses").length).toBeGreaterThan(reads);

  // The answered one leaves the list a moment after its message.
  await expect(accept).toHaveCount(1);
  await button(page, `${f.decline}: Example title`).click();
  await button(page, f.declineYes).click();
  await expect(said(page, f.declined)).toBeVisible();
  expect(site.formerPurchases.map(({ state }) => state)).toEqual(["accepted", "declined", "expired"]);
});

test("a student with nothing there sees nothing, and a fault does not hide the courses", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student/my-courses");
  await expect(heading(page)).toHaveText(en.myCourses.title);
  await expect(page.getByRole("heading", { name: f.title })).toHaveCount(0);
  site.refuseNext("GET /former-purchases", "INTERNAL");
  await page.reload();
  await expect(page.getByText(f.failed)).toBeVisible();
  await button(page, en.action.tryAgain).click();
  await expect(page.getByText(f.failed)).toHaveCount(0);
});

test("the pages of the migration are refused to others, and work in Chinese on a phone", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const counts = { ...exampleBatch.counts, ready: 0, imported: 1 };
  site.batches = [{ ...structuredClone(exampleBatch), state: "imported", counts, actions: ["open", "reverse"] }];
  signedInAs("admin");
  for (const [path, text] of [["", zhHK.migration.rehearsal], ["/products", zhHK.migration.productsIntro], [`/${exampleBatch.id}`, zhHK.migration.differs]] as const) {
    await page.goto(`/zh-HK/admin/shopify-migration${path}`);
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByRole("main").getByText(zhHK.a11y.loadingContent)).toHaveCount(0);
    await expectFits(page);
    await expectAccessible(page);
  }
  const before = site.received.filter(({ path }) => path.startsWith("/migration")).length;
  signedInAs("finance");
  await page.goto("/en/admin/shopify-migration");
  await expect(heading(page)).not.toHaveText(m.title);
  expect(site.received.filter(({ path }) => path.startsWith("/migration"))).toHaveLength(before);
  expect((await page.goto("/en/finance/shopify-migration"))!.status()).toBe(404);
});
