import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleBoard, exampleDecision, exampleProfile, operationsIds } from "../tests/support/operations-examples";
import { button, choose, field, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const c = en.community;
const thread = `/en/student/community/${operationsIds.thread}`;
const said = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const post = (page: Page, name: string) => page.getByRole("article", { name: `Post by ${name}` });
const more = async (page: Page, name: string, item: string) => {
  await page.getByRole("button", { name: `More for the post by ${name}` }).click();
  await page.getByRole("menuitem", { name: item }).click();
};

test("a new person chooses a name, accepts the guidelines, and writes a first post that waits for a moderator", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  Object.assign(site.profile, { pseudonym: null, acceptedVersion: 0 });
  await page.goto("/en/student/community");
  await expect(heading(page)).toHaveText(c.title);
  await expect(page.getByText("LoudTiger · 1 reply")).toBeVisible();
  await expectAccessible(page);
  await button(page, c.newThread).click();
  await field(page, c.name).fill("LoudTiger");
  await button(page, c.join).click();
  await expect(page.getByText(c.mustAccept)).toBeVisible();
  await page.getByText(c.accept).click();
  await button(page, c.join).click();
  await expect(page.getByText(c.nameUsed)).toBeVisible();
  await field(page, c.name).fill("QuietPanda");
  await expect(page.getByRole("link", { name: c.readGuidelines })).toHaveAttribute("href", "/en/policies/community");
  await expectAccessible(page);
  await button(page, c.join).click();

  await field(page, c.threadTitle).fill("Study group");
  await button(page, c.post).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await page.getByRole("textbox", { name: c.text, exact: true }).fill("Write to me on 00000000");
  await page.getByRole("textbox", { name: new RegExp(c.tags) }).fill("biology, 生物，biology");
  await expectAccessible(page);
  await button(page, c.post).click();
  await expect(heading(page)).toHaveText("Study group");
  await expect(page.getByText(c.heldHelp)).toBeVisible();
  expect(site.threads[0]!.tags).toEqual(["biology", "生物"]);
  expect(site.requestsTo("POST /community/threads")).toHaveLength(1);
});

test("typed words stay when the page changes, the language changes and the request fails", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(thread);
  const reply = page.getByRole("textbox", { name: c.yourReply });
  await reply.fill("Start with Sunday.");
  await page.getByRole("link", { name: "繁體中文" }).click();
  await expect(page.getByRole("textbox", { name: zh.community.yourReply })).toHaveValue("Start with Sunday.");
  await page.getByRole("link", { name: "English" }).click();
  await expect(reply).toHaveValue("Start with Sunday.");
  await page.getByRole("link", { name: c.title }).first().click();
  await page.getByRole("link", { name: "How do you plan a week?" }).click();
  await expect(reply).toHaveValue("Start with Sunday.");
  site.refuseNext(`POST /community/threads/${operationsIds.thread}/replies`, "RATE_LIMITED", { retryAfterSeconds: 2 });
  await button(page, c.sendReply).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
  await expect(said(page, c.replySent)).toHaveCount(0);
  await expect(button(page, c.sendReply)).toBeEnabled({ timeout: 5000 });
  await button(page, c.sendReply).click();
  await expect(said(page, c.replySent)).toBeVisible();
  await expect(reply).toHaveValue("");
  await expect(post(page, c.you)).toContainText("Start with Sunday.");
});

test("what people write stays text, its links are marked, and what was removed leaves only a gap", async ({ page, signedInAs }) => {
  signedInAs("student");
  await page.goto(thread);
  const tutor = post(page, "Test Tutor");
  await expect(tutor).toContainText("<b>It helps</b>");
  await expect(tutor).toContainText(c.role.tutor);
  const link = tutor.getByRole("link", { name: "https://example.test/plan" });
  await expect(link).toHaveAttribute("rel", "nofollow ugc noopener");
  await expect(page.getByText(c.notShown)).toHaveCount(1);
  await expect(page.getByRole("main")).not.toContainText("QuietPanda");
  await expectAccessible(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await expectFits(page);
});

test("a person edits, answers, reports, blocks and deletes", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto(thread);
  await page.getByRole("button", { name: "Helpful (0): mark the post by Test Tutor" }).click();
  await expect(page.getByRole("button", { name: "Helpful to you (1): take it back for the post by Test Tutor" })).toBeVisible();
  await page.getByRole("button", { name: "Reply to Test Tutor" }).click();
  const nested = page.getByRole("textbox", { name: c.yourReply }).first();
  await expect(nested).toBeFocused();
  await nested.fill("Thank you!");
  await button(page, c.sendReply).first().click();
  await expect(post(page, c.you)).toContainText("to Test Tutor");

  await more(page, c.you, c.edit);
  await page.getByRole("textbox", { name: c.text }).fill("Thank you, that works.");
  site.replies.at(-1)!.revision = 4;
  await button(page, c.saveEdit).click();
  await expect(page.getByText(en.kept.changedElsewhere)).toBeVisible();
  await button(page, en.kept.keepMine).click();
  await button(page, c.saveEdit).click();
  await expect(said(page, c.editSaved)).toBeVisible();
  await expect(post(page, c.you)).toContainText("edited");
  await more(page, c.you, c.history);
  await expect(page.getByText("Thank you!")).toBeVisible();
  await button(page, en.action.close).click();

  await more(page, "LoudTiger", c.report);
  await expect(page.getByText(c.danger)).toBeVisible();
  await choose(page, c.reason, c.reasons.unsafe);
  await expectAccessible(page);
  await button(page, c.report).click();
  await expect(said(page, c.reported)).toBeVisible();
  expect(site.reports).toEqual([{ postId: operationsIds.firstPost, reason: "unsafe", note: null }]);

  await more(page, "LoudTiger", c.block);
  await button(page, "Block LoudTiger").click();
  await expect(said(page, "You blocked LoudTiger.")).toBeVisible();

  await more(page, c.you, c.delete);
  await button(page, en.shared.holdToDelete).press("Enter");
  await page.getByRole("alertdialog").getByRole("button", { name: c.delete, exact: true }).click();
  await expect(said(page, c.deleted)).toBeVisible();
  await expect(page.getByText(c.wasDeleted)).toBeVisible();
  await expect(page.getByText("Thank you, that works.")).toHaveCount(0);
});

test("boards, tags, saved posts and groups", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  const group = operationsIds.decision;
  site.boards.push({ ...exampleBoard, id: group, kind: "group", title: { en: "Evening readers", "zh-HK": "晚間閱讀" }, isMember: false, canPost: false });
  await page.goto(thread);
  await button(page, c.isSaved.on).click();
  await expect(button(page, c.isSaved.off)).toBeVisible();
  await page.goto("/en/student/community?only=saved");
  await expect(page.getByRole("link", { name: "How do you plan a week?" })).toBeVisible();
  await page.getByRole("button", { name: "Show posts with the tag planning" }).click();
  await expect(page).toHaveURL(/tag=planning/);
  await choose(page, c.board, "Evening readers · group");
  await expect(page.getByText(c.notMember)).toBeVisible();
  await expect(button(page, c.newThread)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "How do you plan a week?" })).toHaveCount(0);
  await button(page, c.joinGroup).click();
  await expect(page.getByText(c.isMember)).toBeVisible();
  await expect(button(page, c.newThread)).toBeVisible();
});

test("decisions show their reason, and an appeal is sent once", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.decisions = [structuredClone(exampleDecision)];
  site.blocks = [{ authorId: "reader-specific-2", name: "LoudTiger", blockedAt: exampleDecision.at }];
  await page.goto("/en/student/community-decisions");
  await expect(page.getByText("Others see you as QuietPanda.")).toBeVisible();
  await expect(page.getByText(`Reason: ${c.reasons.personalDetails}.`)).toBeVisible();
  await button(page, c.appealAction).click();
  await field(page, c.appealMessage).fill("It was an example number.");
  await expectAccessible(page);
  await button(page, c.appealAction).click();
  await expect(said(page, c.appealSent)).toBeVisible();
  await expect(page.getByText(c.appeal.waiting)).toBeVisible();
  await expect(button(page, c.appealAction)).toHaveCount(0);
  await page.getByRole("button", { name: `${c.unblock}: LoudTiger` }).click();
  await expect(page.getByText(c.noBlocks)).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/student/community-decisions");
  await expect(page.getByText(zh.community.decision.hide)).toBeVisible();
  await expectFits(page);
});

test("nobody writes without guidelines or while suspended, and a thread that is gone says nothing about itself", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.profile = { ...exampleProfile, guidelinesVersion: 0, acceptedVersion: 0 };
  await page.goto(thread);
  await expect(page.getByText(c.closed)).toBeVisible();
  await expect(page.getByRole("textbox", { name: c.yourReply })).toHaveCount(0);
  site.profile = { ...exampleProfile, state: "suspended", until: "2027-01-12T02:00:00.000Z" };
  await page.reload();
  await expect(page.getByText(/You cannot write in the community until 12 Jan 2027/)).toBeVisible();
  site.threads = [];
  await page.reload();
  await expect(page.getByText(c.gone)).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("How do you plan a week?");
});
