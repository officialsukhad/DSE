import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { commerceIds, exampleTicket, takenTicket } from "../tests/support/commerce-examples";
import { button, choose, field, heading } from "./support/identity-pages";
import { expectAccessible, expectFits, test } from "./support/site-test";

const { supportDesk: desk, staffTickets, escalations, ticketStars: stars, supportReport: report } = en;
const ticketPage = `/en/support-desk/tickets/${commerceIds.ticket}`;
const said = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

test("support sorts a ticket, asks Finance, and gives it to a colleague", async ({ page, site, signedInAs }) => {
  signedInAs("support");
  site.managedTicket = takenTicket;
  await page.goto(ticketPage);
  const sorting = page.getByRole("region", { name: desk.case });
  await expect(sorting.getByText(desk.queues.payments)).toBeVisible();
  await button(page, desk.sort).click();
  await choose(page, desk.priority, desk.priorities.urgent);
  // Someone else changes the ticket meanwhile.
  site.managedTicket = { ...site.managedTicket, version: 7 };
  await button(page, desk.sort).click();
  await expect(page.getByText(en.shared.changedElsewhere)).toBeVisible();
  await button(page, desk.sort).click();
  await expect(said(page, desk.sorted)).toBeVisible();
  await expect(sorting.getByText("Priority: urgent")).toBeVisible();

  await button(page, desk.ask.finance).click();
  await expect(page.getByText(desk.told.finance)).toBeVisible();
  await button(page, desk.ask.finance).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, desk.question).fill("Was this paid twice?");
  await expectAccessible(page);
  await button(page, desk.ask.finance).click();
  await expect(said(page, desk.asked)).toBeVisible();
  await expect(page.getByText(desk.escalationState.waiting)).toBeVisible();
  await expect(button(page, desk.ask.finance)).toHaveCount(0);

  await button(page, desk.assign).click();
  await choose(page, desk.colleague, "Another Person · 3 open tickets");
  await button(page, desk.assign).click();
  await expect(said(page, desk.assigned)).toBeVisible();
  await expect(page.getByText("Taken by Another Person")).toBeVisible();
  await expect(page.getByText("student@example.test")).toHaveCount(0);
});

test("a text starts an answer, and nothing is sent until it is", async ({ page, site, signedInAs }) => {
  signedInAs("support");
  site.managedTicket = takenTicket;
  await page.goto("/en/support-desk/tickets");
  await page.getByRole("tab", { name: desk.templates }).click();
  await expect(page.getByText("我們已收到你的付款。")).toBeVisible();
  await button(page, desk.addTemplate).click();
  await field(page, desk.templateName).fill("Greeting");
  await field(page, desk.textEn).fill("Hello");
  await button(page, desk.addTemplate).click();
  await expect(page.getByText(en.form.required)).toBeVisible();
  await field(page, desk.textZh).fill("你好");
  await button(page, desk.addTemplate).click();
  await expect(said(page, desk.templateSaved)).toBeVisible();
  await expectAccessible(page);

  await page.goto(ticketPage);
  await field(page, staffTickets.replyTo).fill("Hi.");
  await choose(page, desk.startFrom, "Payment received · Chinese");
  await expect(field(page, staffTickets.replyTo)).toHaveValue("Hi.\n\n我們已收到你的付款。");
  expect(site.requestsTo(`POST /managed-tickets/${commerceIds.ticket}/messages`)).toHaveLength(0);
});

test("the work list filters by queue, and keeps its choice in the address", async ({ page, signedInAs }) => {
  signedInAs("support");
  await page.goto("/en/support-desk/tickets");
  await page.getByRole("tab", { name: desk.workList }).click();
  await expect(page.getByRole("link", { name: "I cannot find my course" })).toHaveAttribute("href", ticketPage);
  await choose(page, desk.queue, desk.queues.technical);
  await expect(page).toHaveURL(/queue=technical/);
  await expect(page.getByText(desk.noCases)).toBeVisible();
});

test("Finance answers a question without seeing the ticket, and others do not get it", async ({ page, site, signedInAs }) => {
  signedInAs("finance");
  await page.goto("/en/finance/escalations");
  await expect(page.getByText("Was this paid twice?")).toBeVisible();
  const answer = page.getByRole("button", { name: escalations.answer }).last();
  await answer.click();
  await field(page, escalations.yourAnswer).fill("No, only once.");
  await expectAccessible(page);
  await page.getByRole("group", { name: /Was this paid twice/ }).getByRole("button", { name: escalations.answer, exact: true }).click();
  await expect(said(page, escalations.sent)).toBeVisible();
  await expect(page.getByText("No, only once.")).toBeVisible();
  expect(site.received.filter(({ path }) => path.includes("managed-tickets"))).toEqual([]);
});

test("a tutor sees no question for Finance", async ({ page, signedInAs }) => {
  signedInAs("tutor");
  await page.goto("/en/tutor/escalations");
  await expect(page.getByText(escalations.none)).toBeVisible();
  await expect(page.getByText("Was this paid twice?")).toHaveCount(0);
});

test("a student rates the help once there is an answer, and never sees what staff see", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.ticket = { ...exampleTicket, state: "open" };
  const path = `/en/student/tickets/${commerceIds.ticket}`;
  await page.goto(path);
  await expect(page.getByRole("heading", { name: en.tickets.messages })).toBeVisible();
  await expect(page.getByText(stars.title)).toHaveCount(0);
  site.ticket = { ...exampleTicket, state: "answered" };
  await page.reload();
  await button(page, stars.send).click();
  await choose(page, stars.stars, stars.choice["4"]);
  await expectAccessible(page);
  await button(page, stars.send).click();
  await expect(said(page, stars.thanks)).toBeVisible();
  expect(site.ticket.feedback).toEqual({ stars: 4, comment: null });
  await page.reload();
  await expect(page.getByText(stars.given.replace("{choice}", stars.choice["4"]))).toBeVisible();
  await button(page, stars.change).click();
  await expect(page.getByRole("button", { name: new RegExp(stars.choice["4"]) })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(desk.case);
});

test("the report says what is not known yet, and the help chat when a person reads", async ({ page, site, signedInAs }) => {
  signedInAs("support");
  await page.goto("/en/support-desk/analytics");
  await expect(heading(page)).toHaveText(report.title);
  await expect(page.getByText(en.shared.notEnough)).toHaveCount(3);
  await expect(page.getByRole("cell", { name: "4" })).toBeVisible();
  await expectAccessible(page);
  await field(page, en.period.from).fill("2027-02-01");
  await field(page, en.period.to).fill("2027-01-01");
  await expect(page.getByText(en.period.daysWrong)).toBeVisible();
  site.supportOptions = { ...site.supportOptions, isOpenNow: false, opensAt: "2027-01-11T02:00:00.000Z" };
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-HK/support-desk/analytics");
  await expect(heading(page)).toHaveText(zh.supportReport.title);
  await expectFits(page);
  await page.goto("/en/help");
  await button(page, en.helpChat.open).click();
  await button(page, en.helpChat.topics.payment).click();
  await expect(page.getByText(/reads tickets again from 11 Jan 2027, 10:00 am/)).toBeVisible();
});
