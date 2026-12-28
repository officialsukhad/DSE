import { expect } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { button, choose, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { goodCode } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const said = (page: import("@playwright/test").Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });

test("a Super admin reads who changed what, and what each kind of staff may do", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const a = en.audit;
  await page.goto("/en/admin/audit-logs");
  await expect(heading(page)).toHaveText(a.title);
  const entries = page.getByRole("list", { name: a.title }).getByRole("listitem");
  await expect(entries).toHaveCount(2);
  // The page has no words for this one yet, so it shows the server's name for it.
  await expect(entries.first()).toContainText("access.extend");
  await expect(entries.first()).toContainText("Reason: Agreed in TEST-0001");
  await expect(entries.last()).toContainText(a.actions.staff.invited);
  await expect(entries.last()).toContainText(a.system);
  await entries.first().getByText(a.details).click();
  await expect(entries.first().getByRole("row").last()).toContainText("endsAt");
  await expectAccessible(page);
  await entries.first().getByRole("link", { name: a.allAbout }).click();
  await expect(entries).toHaveCount(1);
  await page.getByRole("link", { name: a.everything }).click();
  await expect(entries).toHaveCount(2);
  await choose(page, a.action, a.actions.staff.invited);
  await expect(entries).toHaveCount(1);

  const x = en.exports;
  await button(page, x.make).click();
  // The filter above is called "What was done".
  await page.getByRole("button", { name: new RegExp(`${x.kind}$`) }).click();
  await page.getByRole("option", { name: x.kinds.auditLog }).click();
  await page.getByLabel(x.from, { exact: true }).fill("2026-12-01");
  await page.getByLabel(x.reason, { exact: true }).fill("The yearly check");
  const saving = page.waitForEvent("download");
  await button(page, x.make).click();
  await field(page, en.identity.secondStepCode).fill(goodCode);
  await button(page, en.identity.continue).click();
  expect((await saving).suggestedFilename()).toMatch(/^auditLog-2026-12-01-/);

  const p = en.permissionTable;
  await page.goto("/en/admin/permissions");
  await expect(page.getByRole("row", { name: new RegExp(p.names.refund.approve) })).toContainText(en.workspace.finance);
  await expectAccessible(page);
  await choose(page, p.workspace, en.workspace.tutor);
  await expect(page.getByRole("row", { name: new RegExp(p.names.refund.approve) })).toHaveCount(0);
  await expect(page.getByRole("row", { name: new RegExp(p.names.course.create) })).toBeVisible();
  // It was asked for once before the code and once after it. Nothing else on these pages changes anything.
  const writes = site.received.filter(({ method }) => method !== "GET").map(({ method, path }) => `${method} ${path}`);
  expect(writes).toEqual(["POST /exports", "POST /exports"]);
});

test("a Super admin checks a service and sees what became of the emails, without whom they were for", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const i = en.integrations;
  await page.goto("/en/admin/integrations");
  const email = page.getByRole("listitem").filter({ has: page.getByText(i.keys.email, { exact: true }) });
  await expect(email).toContainText(i.states.failing);
  await expect(page.getByRole("listitem").filter({ has: page.getByText(i.keys.video, { exact: true }) })).toContainText(i.help.simulated);
  await expectAccessible(page);
  await email.getByRole("button", { name: i.check }).click();
  await expect(said(page, `${i.keys.email}: ${i.states.working}`)).toBeVisible();
  await expect(email).toContainText(i.help.working);

  await page.goto("/en/admin/notifications");
  await page.getByRole("tab", { name: en.emailDeliveries.tabAll }).click();
  const emails = page.getByRole("list", { name: en.emailDeliveries.title }).getByRole("listitem");
  await expect(emails).toHaveCount(2);
  await expect(emails.last()).toContainText(en.emailDeliveries.states.held);
  await expect(page.getByRole("main")).not.toContainText("00000000-");
  await expectAccessible(page);
  expect(site.requestsTo("POST /integrations/email/check")).toHaveLength(1);
});

test("a repair is announced with both languages, held to confirm, and everyone sees it", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  const s = en.siteSettings;
  await page.goto("/en/admin/system-settings");
  await page.getByLabel(s.newDay, { exact: true }).fill("2027-02-08");
  await button(page, s.addDay).click();
  await choose(page, s.state, s.states.announced);
  await page.getByLabel(s.startsAt).fill("2027-01-10T01:00");
  await page.getByLabel(s.endsAt).fill("2027-01-10T00:30");
  await page.getByLabel(s.messageEn).fill("The video service gets faster.");
  await expect(page.getByText(s.becomes.announced)).toBeVisible();
  await expectAccessible(page);
  await confirmHeld(page, s.save);
  await expect(page.getByText(s.endsBeforeStart)).toBeVisible();
  await expect(page.getByText(s.bothLanguages)).toBeVisible();
  expect(site.requestsTo("PUT /site-settings")).toHaveLength(0);

  await page.getByLabel(s.endsAt).fill("2027-01-10T03:00");
  await page.getByLabel(s.messageZh).fill("影片服務會更快。");
  site.siteSettings.version = 4;
  await confirmHeld(page, s.save);
  await expect(page.getByText(s.changedElsewhere)).toBeVisible();
  await expect(page.getByLabel(s.messageEn)).toHaveValue("The video service gets faster.");
  await button(page, en.kept.keepMine).click();
  site.identity.forgetConfirmations();
  await confirmHeld(page, s.save);
  await proveIdentity(page);
  await expect(said(page, s.saved)).toBeVisible();
  expect(site.siteSettings.holidays).toEqual(["2027-02-08"]);
  expect(site.siteSettings.maintenance).toMatchObject({ state: "announced", startsAt: "2027-01-09T17:00:00.000Z", endsAt: "2027-01-09T19:00:00.000Z" });

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/status");
  await expect(heading(page)).toHaveText(zh.systemStatus.title);
  await expect(page.getByRole("status", { name: zh.maintenance.label })).toContainText("影片服務會更快。");
  await expect(page.getByRole("listitem").filter({ hasText: zh.systemStatus.keys.email })).toContainText(zh.systemStatus.states.unknown);
  await expectAccessible(page);
  await expectFits(page);
});

test("a content editor describes a picture in both languages and orders the public menu", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  const s = en.siteMedia;
  await page.goto("/en/content/media");
  const picture = page.getByRole("list", { name: s.all }).getByRole("listitem");
  await expect(picture).toContainText("A desk with books");
  await expectAccessible(page);
  await picture.getByRole("button", { name: new RegExp(s.change) }).click();
  await page.getByLabel(s.descriptionZh).fill("");
  await picture.getByRole("button", { name: new RegExp(s.change) }).click();
  await expect(picture.getByText(en.form.required)).toBeVisible();
  expect(site.requestsTo(`PUT /site-media/${site.siteMedia[0]!.id}`)).toHaveLength(0);
  await page.getByLabel(s.descriptionZh).fill("書桌");
  await picture.getByRole("button", { name: new RegExp(s.change) }).click();
  await expect(said(page, s.saved)).toBeVisible();
  expect(site.siteMedia[0]!.description).toEqual({ en: "A desk with books", "zh-HK": "書桌" });

  const m = en.menusEditor;
  await page.goto("/en/content/website");
  await page.getByRole("link", { name: m.open, exact: true }).click();
  await expect(heading(page)).toHaveText(m.title);
  await choose(page, m.headerAdd, m.pages.insights);
  await button(page, `Move ${m.pages.insights} up`).click();
  await expectAccessible(page);
  await button(page, m.save).click();
  await expect(said(page, m.saved)).toBeVisible();
  await page.goto("/en/courses");
  await expect(page.getByRole("navigation", { name: en.a11y.mainNavigation }).getByRole("link")).toHaveText([en.nav.insights, en.nav.courses]);
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Example title" })).toBeVisible();
  await expect(page.getByRole("contentinfo").getByRole("link", { name: en.systemStatus.title })).toBeVisible();
});

test("other staff can open none of these pages", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  for (const address of ["admin/audit-logs", "admin/permissions", "admin/integrations", "admin/system-settings", "admin/data-requests", "content/media"]) {
    await page.goto(`/en/${address}`);
    await expect(heading(page)).toHaveText(en.error.forbidden.title);
  }
  expect(site.received.filter(({ path }) => /audit|permission-table|integrations|site-settings|data-requests|site-media/.test(path))).toEqual([]);
});

test("a picture for the site is sent small, as WebP, and one that would not get smaller is sent as it is", async ({ page, site, signedInAs }) => {
  signedInAs("content");
  await page.goto("/en/content/media");
  const png = async (side: number) =>
    Buffer.from(
      await page.evaluate((side) => {
        const canvas = Object.assign(document.createElement("canvas"), { width: side, height: side / 2 });
        const paint = canvas.getContext("2d")!;
        for (let x = 0; x < side; x += 5) {
          paint.fillStyle = `hsl(${x % 360} 60% 50%)`;
          paint.fillRect(x, (x * 7) % 90, 5, side);
        }
        return canvas.toDataURL("image/png").split(",")[1]!;
      }, side),
      "base64",
    );
  const input = page.locator('input[type="file"]');
  const large = await png(3000);
  await input.setInputFiles({ name: "front page.png", mimeType: "image/png", buffer: large });
  await expect.poll(() => [...site.arrived.values()].at(-1) ?? 0).toBeGreaterThan(0);
  const body = site.requestsTo("POST /files").at(-1)!.body as { bytes: number };
  expect(body).toMatchObject({ name: "front page.webp", type: "image/webp", purpose: "sitePicture" });
  expect(body.bytes).toBeLessThan(large.length);
  expect([...site.arrived.values()].at(-1)).toBe(body.bytes);

  await page.reload();
  await input.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("made-up picture") });
  await expect.poll(() => site.requestsTo("POST /files").at(-1)!.body).toMatchObject({ name: "broken.png", type: "image/png", bytes: 15 });
});
