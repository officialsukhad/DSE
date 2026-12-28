import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK } from "../src/i18n/messages/zh-HK";
import type { Alert } from "../src/contracts/monitoring";
import { button, choose, chooseExactly, field, heading } from "./support/identity-pages";
import { goodCode } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const h = en.siteHealth;
const address = "/en/admin/site-health";
const said = (page: Page, text: string) => page.getByRole("main").getByRole("status").filter({ hasText: text });
const figure = (page: Page, name: string) => page.getByRole("list", { name: h.figures }).getByRole("listitem").filter({ hasText: name });
const alert: Alert = {
  id: "00000000-0000-4000-8000-00000000a101",
  version: 1,
  measure: "readTime",
  isDrill: false,
  state: "open",
  value: 900,
  limit: 500,
  startedAt: "2027-02-01T02:00:00.000Z",
  endedAt: null,
  toldCount: 2,
  seenBy: null,
  seenAt: null,
  note: null,
  actions: ["see", "close"],
};
async function giveSecondStep(page: Page) {
  await field(page, en.identity.secondStepCode).fill(goodCode);
  await button(page, en.identity.continue).click();
}

test("an alert is on the first page, is seen, and is closed with a note", async ({ page, site, signedInAs }) => {
  site.alerts = [structuredClone(alert)];
  signedInAs("admin");
  await page.goto("/en/admin");
  const waiting = page.getByRole("list", { name: h.alerts });
  await expect(waiting).toContainText(h.measures.readTime);
  await page.getByRole("link", { name: `${en.staffHome.all}: ${h.alerts}` }).click();
  await expect(heading(page)).toHaveText(h.title);
  await expect(page.getByText("It reached 900 ms. The limit is 500 ms.")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: h.see }).click();
  await expect(said(page, h.nowSeen)).toBeVisible();
  await page.getByRole("button", { name: h.close }).click();
  await button(page, h.close).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, h.closeNote).fill("One slow query. It is repaired.");
  await button(page, h.close).click();
  await expect(said(page, h.nowClosed)).toBeVisible();
  expect(site.alerts[0]).toMatchObject({ state: "closed", note: "One slow query. It is repaired." });
});

test("a figure that nobody could read is not known, and never good", async ({ page, site, signedInAs }) => {
  for (const one of site.siteHealth.measures) if (one.key === "backupAge") Object.assign(one, { value: null, state: "unknown", highest: null, measuredAt: null });
  site.alerts = [{ ...structuredClone(alert), measure: "backupAge", value: null }];
  signedInAs("admin");
  await page.goto(address);
  await expect(page.getByText(h.silent)).toBeVisible();
  const backup = figure(page, h.measures.backupAge);
  await expect(backup.getByText(h.unknown, { exact: true })).toHaveCount(2);
  await expect(backup).toContainText(h.neverMeasured);
  await expect(backup.getByText(h.states.good, { exact: true })).toHaveCount(0);
});

test("a limit is changed in the unit people read, with a reason", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto(address);
  await button(page, `${h.changeLimit}: ${h.measures.errorRate}`).click();
  await expect(field(page, h.limitIn.hundredthsOfPercent)).toHaveValue("1");
  await field(page, h.limitIn.hundredthsOfPercent).fill("1.5");
  await figure(page, h.measures.errorRate).getByRole("textbox", { name: h.reason }).fill("Agreed for the pilot.");
  await figure(page, h.measures.errorRate).getByRole("button", { name: h.changeLimit }).click();
  await giveSecondStep(page);
  await expect(said(page, h.limitSaved)).toBeVisible();
  await expect(figure(page, h.measures.errorRate)).toContainText("Limit 1.5%");
  expect(site.requestsTo("PUT /site-health/limits/errorRate").at(-1)!.body).toMatchObject({ limit: 150, reason: "Agreed for the pilot." });
});

test("someone is always told, and a rehearsal goes to the same people", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto(address);
  const people = page.getByRole("group", { name: h.whoIsTold });
  const boxes = people.getByRole("checkbox");
  await expect(boxes).toHaveCount(2);
  await people.getByText("Test Admin").click();
  await people.getByText("Second Admin").click();
  const recipients = page.getByRole("region", { name: h.recipients });
  await recipients.getByRole("textbox", { name: h.reason }).fill("Second Admin is away.");
  await recipients.getByRole("button", { name: en.action.save }).click();
  expect(site.requestsTo("PUT /alert-recipients")).toHaveLength(0);
  await people.getByText("Test Admin").click();
  await recipients.getByRole("button", { name: en.action.save }).click();
  await giveSecondStep(page);
  await expect.poll(() => site.recipients.people.map(({ isTold }) => isTold)).toEqual([true, false]);
  await expect(boxes.nth(1)).not.toBeChecked();

  await button(page, h.drillAlert).click();
  await choose(page, h.figure, h.measures.queueAge);
  await button(page, h.drillAlert).click();
  await expect(said(page, h.drilled)).toBeVisible();
  await expect(page.getByText(`${h.isDrill}: ${h.measures.queueAge}`)).toBeVisible();
});

test("a rehearsal that missed the goal cannot be saved as passed", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto(address);
  await choose(page, h.addDrill, h.drillKinds.restore);
  await field(page, h.minutesToReturn).fill("300");
  await field(page, h.minutesOfLoss).fill("10");
  await chooseExactly(page, h.result, h.passed);
  await field(page, h.drillNote).fill("The copy was slow.");
  await button(page, h.saveDrill).click();
  await expect(page.getByText(h.drillMisfit).first()).toBeVisible();
  expect(site.requestsTo("POST /drills")).toHaveLength(0);
  await chooseExactly(page, h.result, h.failed);
  await button(page, h.saveDrill).click();
  await expect(said(page, h.drillSaved)).toBeVisible();
  await expect(page.getByText("Back after 300 min · 10 min lost")).toBeVisible();
  expect(site.drills[0]).toMatchObject({ kind: "restore", hasPassed: false, minutesToReturn: 300, learners: null });
});

test("site health is refused to others, and works in Chinese on a phone", async ({ page, site, signedInAs }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  site.alerts = [structuredClone(alert)];
  signedInAs("admin");
  await page.goto("/zh-HK/admin/site-health");
  await expect(page.getByText(zhHK.siteHealth.measures.readTime).first()).toBeVisible();
  await expect(page.getByRole("group", { name: zhHK.siteHealth.whoIsTold })).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
  signedInAs("support");
  expect((await page.goto("/en/support/site-health"))!.status()).toBe(404);
  const before = site.requestsTo("GET /site-health").length;
  await page.goto(address);
  await expect(heading(page)).not.toHaveText(h.title);
  expect(site.requestsTo("GET /site-health")).toHaveLength(before);
});
