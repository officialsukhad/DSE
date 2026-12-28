import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { button, choose, confirmHeld, field, heading, proveIdentity } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const m = en.moderation;
const said = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });

test("a moderator reads a report without names and hides the post with a reason", async ({ page, site, signedInAs }) => {
  signedInAs("support");
  await page.goto("/en/support-desk/moderation");
  await expect(heading(page)).toHaveText(m.title);
  await expect(page.getByRole("tab", { name: m.boards })).toHaveCount(0);
  const cases = page.getByRole("list", { name: m.cases }).getByRole("listitem");
  await expect(cases).toContainText(en.community.reasons.personalDetails);
  await expectAccessible(page);
  await cases.getByRole("link").click();
  await expect(heading(page)).toHaveText("How do you plan a week?");
  await expect(page.getByRole("region", { name: m.post })).toContainText("LoudTiger wrote");
  // What was reported can have been changed since, also the title.
  site.history = [{ revision: 1, at: site.moderationCases[0]!.post.at, body: "My number is …", title: "Who wants my number?" }];
  await page.getByText(en.community.history).click();
  await expect(page.getByRole("list", { name: en.community.history })).toContainText("Who wants my number?");
  await expect(page.getByRole("list", { name: en.community.history })).toContainText("My number is …");
  // Whose account it is, is only for a Super admin.
  await expect(page.getByRole("region", { name: m.whoTitle })).toHaveCount(0);
  await choose(page, m.whatToDo, m.actions.hide);
  await button(page, m.actions.hide).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, m.note).fill("A phone number is in it.");
  await expectAccessible(page);
  site.moderationCases[0]!.version = 5;
  await button(page, m.actions.hide).click();
  await expect(page.getByText(en.shared.changedElsewhere)).toBeVisible();
  await expect(field(page, m.note)).toHaveValue("A phone number is in it.");
  await button(page, m.actions.hide).click();
  await expect(said(page, m.done.hide)).toBeVisible();
  await expect(page.getByText(m.closed, { exact: true })).toBeVisible();
  expect(site.moderationCases[0]!.history[0]).toMatchObject({ action: "hide", reason: "personalDetails" });
  await page.goto("/en/support-desk/moderation");
  await expect(page.getByText(m.none)).toBeVisible();
  await choose(page, m.state, m.states.closed);
  await expect(cases).toHaveCount(1);
});

test("someone in danger comes with words, a limit needs its days, and an appeal goes to another person", async ({ page, site, signedInAs }) => {
  signedInAs("support");
  const [first] = site.moderationCases;
  Object.assign(first!, { reasons: ["unsafe"], notes: [], actions: ["limit"] });
  const address = `/en/support-desk/moderation/${first!.id}`;
  await page.goto(address);
  await expect(page.getByText(m.dangerTitle)).toBeVisible();
  await choose(page, m.whatToDo, m.actions.limit);
  await field(page, m.note).fill("Many posts in an hour.");
  await field(page, m.days).fill("400");
  await button(page, m.actions.limit).click();
  await expect(page.getByText("Enter 365 or less")).toBeVisible();
  await field(page, m.days).fill("7");
  await button(page, m.actions.limit).click();
  await expect(said(page, m.done.limit)).toBeVisible();

  Object.assign(first!, { kind: "appeal", state: "open", appeal: "It was my own old number.", actions: ["uphold", "overturn"] });
  await page.reload();
  await expect(page.getByText("It was my own old number.")).toBeVisible();
  await choose(page, m.whatToDo, m.actions.overturn);
  await field(page, m.note).fill("The number does not work.");
  site.refuseNext(`POST /moderation-cases/${first!.id}/actions`, "ACTION_FORBIDDEN");
  await button(page, m.actions.overturn).click();
  await expect(page.getByText(m.another)).toBeVisible();

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(address.replace("/en/", "/zh-HK/"));
  await expect(page.getByText(zh.moderation.dangerTitle)).toBeVisible();
  await expectAccessible(page);
  await expectFits(page);
});

test("a Super admin finds the account only with a reason and the password, and sets up a board", async ({ page, site, signedInAs }) => {
  signedInAs("admin");
  await page.goto(`/en/admin/moderation/${site.moderationCases[0]!.id}`);
  await button(page, m.who).click();
  site.identity.forgetConfirmations();
  await field(page, m.whoReason).fill("Someone may be hurt.");
  await confirmHeld(page, m.who);
  await expect(page.getByText("Test Student")).toHaveCount(0);
  await proveIdentity(page);
  await expect(page.getByRole("link", { name: "Open the account of Test Student" })).toBeVisible();
  await page.reload();
  await expect(button(page, m.who)).toBeVisible();
  await expect(page.getByText("Test Student")).toHaveCount(0);

  await page.goto("/en/admin/moderation");
  await page.getByRole("tab", { name: m.boards }).click();
  await button(page, m.newBoard).click();
  await choose(page, m.boardKind, m.boardKinds.subject);
  await field(page, m.titleEn).fill("Mathematics");
  await field(page, m.titleZh).fill("數學");
  await choose(page, m.slowMode, "On this board you can write once in 1 minute.");
  await button(page, m.newBoard).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await page.getByRole("button", { name: `${en.shared.none} ${m.subject}` }).click();
  await page.getByRole("option").nth(1).click();
  await expectAccessible(page);
  await button(page, m.newBoard).click();
  await expect(said(page, /Saved/)).toBeVisible();
  expect(site.managedBoards[1]).toMatchObject({ kind: "subject", slowModeSeconds: 60, isHeldFirst: false, description: null });
  await button(page, `${m.changeBoard}: Mathematics`).click();
  await page.getByText(m.heldFirst).click();
  await button(page, m.changeBoard).click();
  await expect(page.getByRole("list", { name: m.boards }).getByRole("listitem").last()).toContainText(m.isHeld);
});

test("other staff cannot open moderation", async ({ page, site, signedInAs }) => {
  signedInAs("tutor", "content");
  await page.goto("/en/support-desk/moderation");
  await expect(heading(page)).toHaveText(en.error.forbidden.title);
  expect(site.received.filter(({ path }) => path.includes("moderation"))).toEqual([]);
});
