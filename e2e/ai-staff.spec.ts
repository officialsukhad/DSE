import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft } from "../tests/support/catalogue-examples";
import { button, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const d = en.aiDrafts;
const a = en.aiSettings;
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });
const own = (page: Page, site: { identity: { readyViewer: (context: ReturnType<Page["context"]>) => { id: string } | null } }) => ({ ownerId: site.identity.readyViewer(page.context())!.id, ownerName: "Tai Man Chan" });

test("while drafts are off there is no menu entry, and the page says so", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  await page.goto("/en/tutor/ai-assistant");
  await expect(page.getByText(d.off)).toBeVisible();
  await expect(page.getByRole("link", { name: en.nav.aiTeachingAssistant })).toHaveCount(0);
  await expectAccessible(page);
  expect(site.received.filter(({ path }) => path.startsWith("/ai-drafts"))).toEqual([]);
});

test("a tutor asks once, reads the draft and puts a question into the bank as a draft", async ({ page, site, signedInAs }) => {
  signedInAs("tutor");
  site.turnDraftsOn();
  site.addCourse(algebraDraft, own(page, site));
  await page.goto("/en/tutor/ai-assistant");
  await expect(page.getByText(en.ai.isAi).first()).toBeVisible();
  await expect(page.getByText(en.ai.simulated)).toBeVisible();
  await expect(page.getByRole("link", { name: en.nav.aiTeachingAssistant })).toBeVisible();
  await button(page, d.make).click();
  await expect(page.getByText(en.form.required).first()).toBeVisible();
  await field(page, d.instructions).fill("Quadratic equations, easy.");
  await field(page, d.count).fill("40");
  await button(page, d.make).click();
  await expect(page.getByText("Enter 10 or less")).toBeVisible();
  await field(page, d.count).fill("1");
  site.nextDraft = { state: "working" };
  site.loseNext("POST /ai-drafts");
  await button(page, d.make).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await expect(field(page, d.instructions)).toHaveValue("Quadratic equations, easy.");
  await button(page, d.make).click();
  await expect(page.getByText(d.working)).toBeVisible();
  expect(site.aiDrafts).toHaveLength(1);
  site.aiDrafts[0]!.state = "ready";
  await expect(page.getByText(d.isDraft, { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByText("Take question 1").click();
  await button(page, d.keep).click();
  await button(page, d.keep).click();
  await expect(said(page, /as a draft/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open question 1" })).toHaveAttribute("href", /\/en\/tutor\/question-bank\//);
  expect(site.questions.at(-1)!.item.latest).toBeNull();
  await page.getByRole("button", { name: new RegExp(`^${d.delete}`) }).click();
  await page.getByRole("button", { name: d.delete, exact: true }).click();
  await expect(said(page, d.deleted)).toBeVisible();

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/tutor/ai-assistant");
  await expect(heading(page)).toHaveText(zh.aiDrafts.title);
  await expectAccessible(page);
  await expectFits(page);
});

test("a Super admin cannot turn AI on without a contract, sets the limits, and looks at an answer", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto("/en/admin/system-settings");
  await page.getByRole("tab", { name: a.tab, exact: true }).click();
  await expect(page.getByText(a.provider.none)).toBeVisible();
  await expect(page.getByText(a.spentUnknown)).toBeVisible();
  await button(page, a.change).click();
  await expect(page.getByRole("checkbox", { name: a.tutorOn })).toHaveCount(0);
  await field(page, a.monthlyLimit).fill("250.50");
  await expectAccessible(page);
  site.identity.forgetConfirmations();
  await confirmHeld(page, a.change);
  await proveIdentity(page);
  await expect(said(page, a.saved)).toBeVisible();
  expect(site.managedAi).toMatchObject({ tutorOn: false, monthlyLimitCents: 25050, version: 2 });

  Object.assign(site.managedAi, { canTurnOn: true, provider: "simulated" });
  await page.reload();
  await page.getByRole("tab", { name: a.tab, exact: true }).click();
  await button(page, a.change).click();
  await page.getByText(a.tutorOn).click();
  await confirmHeld(page, a.change);
  await expect(page.getByText(a.tutorIsOn)).toBeVisible();

  await page.getByRole("button", { name: new RegExp(`^${a.done}`) }).click();
  await field(page, a.note).fill("The answer was wrong.");
  await page.getByRole("button", { name: a.done, exact: true }).click();
  await expect(said(page, a.doneSaid)).toBeVisible();
  expect(site.aiReports[0]!.isDone).toBe(true);
});
