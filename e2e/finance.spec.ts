import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { commerceIds, exampleManagedOrder, exampleManagedRefund, takenTicket } from "../tests/support/commerce-examples";
import { alert, button, choose, field, heading } from "./support/identity-pages";
import { goodCode, password } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const { staffOrders, review, staffRefunds, coupons, staffTickets } = en;
const orderPage = `/en/finance/orders/${commerceIds.order}`;
const refundPage = `/en/finance/refunds/${commerceIds.refund}`;
const ticketPage = `/en/support-desk/tickets/${commerceIds.ticket}`;
const said = (page: Page, text: string) => page.getByRole("main").getByRole("status").filter({ hasText: text });
const amount = /^Amount for /;

/** Answers the questions that come before a sensitive change. */
async function prove(page: Page) {
  await page.getByLabel(en.identity.currentPassword, { exact: true }).fill(password);
  await page.keyboard.press("Enter");
  await field(page, en.identity.secondStepCode).fill(goodCode);
  await page.keyboard.press("Enter");
}

test.describe("orders and payments", () => {
  test("are searched and filtered, without a name or email in the address", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    await page.goto("/en/finance/orders");
    await expect(page.getByRole("link", { name: /DSE-EXAMPLE1/ })).toBeVisible();
    await page.getByRole("searchbox").fill("student@example.test");
    await expect.poll(() => site.requestsTo("GET /managed-orders").at(-1)?.query.get("q")).toBe("student@example.test");
    expect(page.url()).not.toContain("example.test");
    await choose(page, staffOrders.needs, staffOrders.needsReview);
    await expect(page.getByText(staffOrders.none)).toBeVisible();
    await expect(page).toHaveURL(/needs=needsReview$/);
    await expectAccessible(page);
    await button(page, staffOrders.clear).click();
    await choose(page, staffOrders.refunded, staffOrders.refundedAmount.part);
    await expect(page).toHaveURL(/refunded=part$/);
    await choose(page, staffOrders.refunded, staffOrders.all);
    await expect(page).toHaveURL(/orders$/);
    await expect(page.getByRole("link", { name: /DSE-EXAMPLE1/ })).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveValue("");
  });

  test("show the money records and what the order gave", async ({ page, signedInAs }) => {
    signedInAs("finance");
    await page.goto("/en/finance/payments");
    await page.getByRole("link", { name: /DSE-EXAMPLE1/ }).click();
    await expect(page.getByRole("region", { name: staffOrders.ledger })).toContainText("HK$567");
    await expect(page.getByRole("region", { name: staffOrders.access })).toContainText(staffOrders.accessState.active);
    await expectAccessible(page);
  });

  test("a second payment is sent back, and access cannot be given for it", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    site.identity.forgetConfirmations();
    site.managedOrder = {
      ...exampleManagedOrder,
      needsReview: true,
      reviews: [{ paymentId: commerceIds.payment, reason: "paidTwice", since: "2027-01-05T03:00:00.000Z", actions: ["payBack"] }],
    };
    await page.goto(orderPage);
    await expect(page.getByText(review.reason.paidTwice)).toBeVisible();
    await expect(button(page, review.giveAccess)).toHaveCount(0);
    await button(page, review.payBack).click();
    await button(page, review.payBack).click();
    await expect(page.getByText(en.form.required)).toBeVisible();
    await field(page, review.note).fill("Paid in two tabs");
    await button(page, review.payBack).click();
    await prove(page);
    await expect(said(page, review.done.payBack)).toBeVisible();
    const sent = site.requestsTo(`POST /managed-orders/${commerceIds.order}/resolve`).at(-1)!;
    expect(sent.body).toMatchObject({ paymentId: commerceIds.payment, decision: "payBack", note: "Paid in two tabs" });
  });

  test("explain why someone cannot decide", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    site.managedOrder = {
      ...exampleManagedOrder,
      needsReview: true,
      reviews: [{ paymentId: commerceIds.payment, reason: "placeGone", since: "2027-01-05T03:00:00.000Z", actions: [] }],
      actions: [],
    };
    await page.goto(orderPage);
    await expect(page.getByText(review.cannot)).toBeVisible();
    await expect(page.getByText(staffRefunds.start)).toHaveCount(0);
  });

  test("are closed to others", async ({ page, site, signedInAs }) => {
    signedInAs("support");
    await page.goto(orderPage);
    await expect(heading(page)).toHaveText(en.error.forbidden.title);
    expect(site.requestsTo(`GET /managed-orders/${commerceIds.order}`)).toHaveLength(0);
  });
});

test.describe("refunds", () => {
  test("a part is approved after proof", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    site.identity.forgetConfirmations();
    await page.goto("/en/finance/refunds");
    await page.getByRole("link", { name: /DSE-EXAMPLE1/ }).click();
    await expect(page.getByText(exampleManagedRefund.details!)).toBeVisible();
    await expect(page.getByText("Paid 4 Jan 2027")).toBeVisible();
    await expect(page.getByText(staffRefunds.rule)).toBeVisible();
    await expect(page.getByText("Paid HK$567, and HK$567 can still be paid back")).toBeVisible();
    // The rule is for a change of mind. It does not decide about a course that was not as described.
    site.managedRefund = { ...exampleManagedRefund, reason: "notAsDescribed" };
    await page.reload();
    await expect(page.getByText(en.refund.reasons.notAsDescribed)).toBeVisible();
    await expect(page.getByText(staffRefunds.ruleOurFault)).toBeVisible();
    await expect(page.getByText(staffRefunds.rule)).toHaveCount(0);
    await button(page, staffRefunds.approve).click();
    const pay = page.getByRole("textbox", { name: amount });
    await expect(pay).toHaveValue("567");
    await pay.fill("567.01");
    await field(page, staffRefunds.note).fill("Agreed by phone");
    await button(page, staffRefunds.approve).click();
    await expect(page.getByText("Enter an amount up to HK$567")).toBeVisible();
    await pay.fill("200.50");
    await expectAccessible(page);
    await button(page, staffRefunds.approve).click();
    await prove(page);
    await expect(said(page, staffRefunds.done.approve)).toBeFocused();
    await expect(page.getByText("HK$200.50").first()).toBeVisible();
    // It is decided, so what is left without it would only confuse.
    await expect(page.getByText("Paid HK$567", { exact: true })).toBeVisible();
    const sent = site.requestsTo(`POST /managed-refunds/${commerceIds.refund}/actions`).at(-1)!;
    expect(sent.body).toMatchObject({ lines: [{ lineId: commerceIds.line, amountCents: 20_050 }], message: null });
  });

  test("a refusal needs words for the student", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    site.identity.forgetConfirmations();
    await page.goto(refundPage);
    await button(page, staffRefunds.refuse).click();
    await field(page, staffRefunds.note).fill("Too late");
    await button(page, staffRefunds.refuse).click();
    await expect(page.getByText(en.form.required)).toBeVisible();
    await field(page, staffRefunds.message).fill("The course has ended.");
    await button(page, staffRefunds.refuse).click();
    await prove(page);
    await expect(said(page, staffRefunds.done.refuse)).toBeVisible();
    expect(site.managedRefund.state).toBe("refused");
  });

  test("someone else's newer decision is shown, and nothing is sent twice", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    site.identity.forgetConfirmations();
    await page.goto(refundPage);
    await button(page, staffRefunds.approve).click();
    await field(page, staffRefunds.note).fill("Agreed");
    site.managedRefund = { ...exampleManagedRefund, version: 2, state: "refused", actions: [] };
    await button(page, staffRefunds.approve).click();
    await prove(page);
    await expect(page.getByText(staffRefunds.state.refused, { exact: true }).first()).toBeVisible();
    await expect(button(page, staffRefunds.approve)).toHaveCount(0);
  });

  test("a disputed payment says why nothing can be paid back", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    site.managedRefund = { ...exampleManagedRefund, isDisputed: true, actions: ["refuse"] };
    await page.goto(refundPage);
    await expect(page.getByText(staffRefunds.disputed)).toBeVisible();
    await expect(button(page, staffRefunds.approve)).toHaveCount(0);
  });

  test("staff start one, and a second person has to agree", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    site.identity.forgetConfirmations();
    await page.goto(orderPage);
    await page.getByText(staffRefunds.start, { exact: true }).first().click();
    await field(page, staffRefunds.note).fill("Agreed with the student");
    await button(page, staffRefunds.start).click();
    await expect(page.getByText(staffRefunds.amountNeeded)).toBeVisible();
    await page.getByRole("textbox", { name: amount }).fill("100");
    await button(page, staffRefunds.start).click();
    await prove(page);
    await expect(page).toHaveURL(new RegExp(`${refundPage}$`));
    await expect(page.getByText(staffRefunds.state.awaitingSecond, { exact: true })).toBeVisible();
    expect(site.requestsTo("POST /managed-refunds").at(-1)!.body).toMatchObject({ orderId: commerceIds.order });
  });
});

test.describe("coupons", () => {
  test("are made, changed and paused", async ({ page, site, signedInAs }) => {
    signedInAs("marketing");
    site.identity.forgetConfirmations();
    await page.goto("/en/marketing/coupons");
    await expect(page.getByText("EXAMPLE10").first()).toBeVisible();
    await button(page, coupons.new).click();
    const form = page.getByRole("region", { name: coupons.new });
    await field(page, coupons.code).fill("example10");
    await field(page, coupons.name).fill("January");
    await page.getByRole("textbox", { name: /^Percentage/ }).fill("95");
    await page.getByLabel(coupons.starts).fill("2027-01-01T00:00");
    await page.getByLabel(coupons.ends).fill("2026-12-01T00:00");
    await button(page, coupons.save).click();
    await expect(form.getByText(coupons.endsLater)).toBeVisible();
    await page.getByRole("textbox", { name: /^Percentage/ }).fill("15");
    await page.getByLabel(coupons.ends).fill("2027-02-01T00:00");
    await expectAccessible(page);
    await button(page, coupons.save).click();
    await prove(page);
    // The code is taken.
    await expect(form.getByText(en.form.alreadyUsed)).toBeVisible();
    await field(page, coupons.code).fill("january15");
    await button(page, coupons.save).click();
    await expect(said(page, coupons.saved)).toBeVisible();
    // Midnight in Hong Kong.
    expect(site.coupons[0]).toMatchObject({ code: "JANUARY15", startsAt: "2026-12-31T16:00:00.000Z", courseIds: null });

    await button(page, "Edit EXAMPLE10").click();
    await expect(field(page, coupons.code)).toHaveAttribute("readonly", "");
    await page.getByText(coupons.paused).click();
    await button(page, coupons.save).click();
    await expect(page.getByRole("list", { name: staffOrders.list }).getByText(coupons.state.paused, { exact: true })).toBeVisible();
  });
});

test("the coupon form is readable while its courses load", async ({ page, site, signedInAs }) => {
  signedInAs("marketing");
  const release = site.hold("/courses?locale=en&limit=100");
  await page.goto("/en/marketing/coupons");
  await button(page, coupons.new).click();
  await expect(page.getByText(coupons.coursesHelp)).toBeVisible();
  await expect(page.getByRole("button", { name: coupons.courses })).toBeDisabled();
  await expectAccessible(page);
  release();
});

test.describe("support tickets", () => {
  test("show the student only once taken, and keep a note private", async ({ page, site, signedInAs }) => {
    signedInAs("support");
    await page.goto("/en/support-desk/tickets");
    await page.getByRole("link", { name: "I cannot find my course" }).click();
    await expect(page.getByText(staffTickets.takeToSee)).toBeVisible();
    await expect(page.getByText("student@example.test")).toHaveCount(0);
    await button(page, staffTickets.take).click();
    await expect(said(page, staffTickets.done.take)).toBeVisible();
    await expect(page.getByText("student@example.test")).toBeVisible();
    await expectAccessible(page);

    await field(page, staffTickets.replyTo).fill("It is in My Courses.");
    // What was typed as an answer never turns into a note, or the other way round.
    await page.getByRole("tab", { name: staffTickets.writeNote }).click();
    await expect(field(page, staffTickets.writeNote)).toHaveValue("");
    await field(page, staffTickets.writeNote).fill("Called twice.");
    await button(page, staffTickets.saveNote).click();
    await expect(said(page, staffTickets.savedNote)).toBeVisible();
    await page.getByRole("tab", { name: staffTickets.replyTo }).click();
    await expect(field(page, staffTickets.replyTo)).toHaveValue("It is in My Courses.");
    await button(page, staffTickets.sendReply).click();
    await expect(said(page, staffTickets.sentReply)).toBeVisible();
    expect(site.requestsTo(`POST /managed-tickets/${commerceIds.ticket}/messages`).map(({ body }) => body)).toEqual([
      { kind: "note", message: "Called twice." },
      { kind: "reply", message: "It is in My Courses." },
    ]);
  });

  test("read the parent contact only when asked, and save the call", async ({ page, site, signedInAs }) => {
    signedInAs("support");
    site.managedTicket = takenTicket;
    await page.goto(ticketPage);
    const looks = () => site.requestsTo(`POST /managed-tickets/${commerceIds.ticket}/parent-contact`);
    await expect(button(page, staffTickets.showParent)).toBeVisible();
    expect(looks()).toHaveLength(0);
    await button(page, staffTickets.showParent).click();
    await expect(page.getByText("Test Parent")).toBeVisible();
    await expect(page.getByText(staffTickets.parentRules)).toBeVisible();
    expect(looks()).toHaveLength(1);
    await field(page, staffTickets.parentCall).fill("The refund policy.");
    await button(page, staffTickets.saveCall).click();
    await expect(said(page, staffTickets.callSaved)).toBeVisible();
    await expect(page.getByText("Test Parent")).toHaveCount(0);
  });

  test("hide a parent contact that is too new", async ({ page, site, signedInAs }) => {
    signedInAs("support");
    site.managedTicket = takenTicket;
    site.parent = { state: "tooNew", usableFrom: "2027-01-10T00:00:00.000Z" };
    await page.goto(ticketPage);
    await button(page, staffTickets.showParent).click();
    await expect(page.getByText(/changed less than 7 days ago/)).toBeVisible();
    await expect(field(page, staffTickets.parentCall)).toHaveCount(0);
  });

  test("tell someone who was too late", async ({ page, site, signedInAs }) => {
    signedInAs("support");
    await page.goto(ticketPage);
    await expect(button(page, staffTickets.take)).toBeVisible();
    site.managedTicket = { ...site.managedTicket, version: 2, assignee: { name: "Another Person", isMe: false }, actions: [] };
    await button(page, staffTickets.take).click();
    await expect(alert(page)).toContainText(en.error.conflict.title);
    await expect(page.getByText("Taken by Another Person")).toBeVisible();
    await expect(button(page, staffTickets.take)).toHaveCount(0);
  });
});

test.describe("on a small phone, in both languages", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const locale of ["en", "zh-HK"] as const) {
    test(`nothing is too wide in ${locale}`, async ({ page, site, signedInAs }) => {
      signedInAs("admin");
      site.managedTicket = takenTicket;
      const texts = locale === "en" ? en : zh;
      for (const [path, shown] of [
        ["orders", "HK$567"],
        [`orders/${commerceIds.order}`, texts.staffOrders.ledger],
        ["payments", "HK$567"],
        ["refunds", texts.staffRefunds.state.requested],
        [`refunds/${commerceIds.refund}`, texts.staffRefunds.history],
        ["coupons", "EXAMPLE10"],
        ["tickets", texts.staffTickets.takenByMe],
        [`tickets/${commerceIds.ticket}`, texts.staffTickets.parent],
      ] as const) {
        await page.goto(`/${locale}/admin/${path}`);
        await expect(page.getByRole("main").getByText(shown, { exact: true }).filter({ visible: true }).first()).toBeVisible();
        await expectFits(page);
        await expectAccessible(page);
      }
    });
  }
});
