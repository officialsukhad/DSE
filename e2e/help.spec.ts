import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { exampleIds } from "../tests/support/catalogue-examples";
import { button, field } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const h = en.helpChat;
const open = (page: Page, words: { open: string } = h) => page.getByRole("banner").getByRole("button", { name: words.open, exact: true });
const panel = (page: Page) => page.getByRole("dialog");

test("a visitor finds prepared answers, an article and the ways to a person", async ({ page }) => {
  await page.goto("/en");
  await open(page).focus();
  await page.keyboard.press("Enter");
  await expect(panel(page).getByText(h.prepared)).toBeVisible();
  await expect(panel(page).getByRole("listitem")).toHaveCount(6);
  for (const topic of Object.keys(h.topics) as (keyof typeof h.topics)[]) {
    await button(page, h.topics[topic]).click();
    await expect(panel(page).getByRole("heading", { name: h.topics[topic] })).toBeFocused();
    await expect(panel(page).getByText(h.answers[topic])).toBeVisible();
    await expect(panel(page).getByRole("link", { name: h.contact })).toBeVisible();
    await button(page, h.back).click();
  }
  await button(page, h.topics.payment).click();
  await expect(panel(page).getByRole("link", { name: en.action.signIn })).toHaveAttribute("href", "/en/sign-in?next=%2Fen");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(open(page)).toBeFocused();
});

test("a student writes to a person. What was typed stays, and a lost reply makes no second ticket", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  await page.goto("/en/student");
  await open(page).click();
  await button(page, h.topics.refund).click();
  await button(page, h.send).click();
  await expect(panel(page).getByText(en.form.required).first()).toBeVisible();
  await field(page, h.subject).fill("My refund");
  await field(page, h.message).fill("Where is it?");
  await panel(page).getByRole("group", { name: h.history }).getByText(h.topics.refund).click();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "繁體中文" }).click();
  await open(page, zh.helpChat).click();
  await expect(field(page, zh.helpChat.subject)).toHaveValue("My refund");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "English" }).click();
  await open(page).click();
  site.loseNext("POST /help-chats/ticket");
  await button(page, h.send).click();
  await expect(panel(page).getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await expect(panel(page).getByText(/^Sent\./)).toHaveCount(0);
  await button(page, en.action.close).click();
  await open(page).click();
  await button(page, h.send).click();
  await expect(panel(page).getByText(/^Sent\./)).toBeFocused();
  const asked = site.requestsTo("POST /help-chats/ticket");
  expect(asked).toHaveLength(2);
  expect(asked[0]!.key).toBe(asked[1]!.key);
  expect(asked[1]!.body).toEqual({
    topic: "refund",
    subject: "My refund",
    message: "Where is it?",
    history: [
      { from: "student", text: h.topics.refund },
      { from: "help", text: h.answers.refund },
    ],
  });
  await panel(page).getByRole("link", { name: h.openTicket }).click();
  await expect(page).toHaveURL(/\/en\/student\/tickets\/[0-9a-f-]{36}$/);
  await expect(panel(page)).toHaveCount(0);
});

test("the help is not on the checkout or in a test, and covers nothing on a phone", async ({ page, signedInAs }) => {
  signedInAs("student");
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/zh-HK/student");
  await open(page, zh.helpChat).click();
  await button(page, zh.helpChat.topics.moreHelp).click();
  await expect(page.getByRole("searchbox", { name: zh.helpChat.search })).toBeVisible();
  await expectFits(page);
  await expectAccessible(page);
  await button(page, zh.action.close).click();
  expect(await open(page, zh.helpChat).evaluate((element) => getComputedStyle(element.parentElement!).position)).toBe("static");
  for (const path of ["checkout", `student/attempts/${exampleIds.algebra}`]) {
    await page.goto(`/en/${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(open(page)).toHaveCount(0);
  }
});
