import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import { algebraDraft, contentDrafts } from "../tests/support/catalogue-examples";
import { messageAbout, messageAboutRefund, readPaymentPage, sendPaymentMessage, type SimulatedState } from "../tests/support/simulated-payments";
import { button, choose, field, heading } from "./support/identity-pages";
import { asAdministrator, forgetAttempts, hasRealServer, inNewBrowser, newStaff, newStudent } from "./support/real-server";

// Buying a course against the real server. The payment company is made up, and no money moves.
const { ADMIN_DATABASE_URL, AUTH_SECRET, PAYMENTS_DATABASE_URL } = process.env;
test.skip(!hasRealServer || !ADMIN_DATABASE_URL || !AUTH_SECRET || !PAYMENTS_DATABASE_URL, "needs the local database, its administrator and the payments login");
test.beforeAll(forgetAttempts);

const { buying, cart, coupons, payment, myCourses, notifications, orders, refund, staffOrders, staffRefunds, staffTickets, tickets } = en;

/** Sends what the page of a signed-in person would send. */
async function call<Reply>(page: Page, method: string, path: string, body?: object): Promise<Reply> {
  const { status, reply } = await page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api/v1${path}`, {
        method,
        ...(body && { body: JSON.stringify(body) }),
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      });
      return { status: response.status, reply: await response.json() };
    },
    { method, path, body },
  );
  expect(status, `${method} ${path} ${JSON.stringify(reply)}`).toBeLessThan(300);
  return reply;
}

const said = (page: Page, text: string) => page.getByRole("main").getByRole("status").filter({ hasText: text });

type Versioned = { id: string; version: number };

/** Nothing can be bought before the refund terms are published. */
async function publishRefundTerms(admin: Page) {
  const [page] = await asAdministrator("select id from app.content_items where kind = 'pages' and slug = 'refunds'");
  const path = `/site-content/pages/${(page as { id: string }).id}`;
  let item = await call<Versioned & { live: { state: string } | null }>(admin, "GET", path);
  if (item.live?.state === "published") return;
  const content = { ...contentDrafts.pages, key: "refunds", title: { en: "Made-up refund terms", "zh-HK": "虛構退款條款" } };
  item = await call(admin, "PUT", `${path}/draft`, { version: item.version, content });
  await call(admin, "POST", `${path}/actions`, { action: "publish", version: item.version, publishAt: null });
}

/** A published course with one class. The pages that make these have their own tests. */
async function publishCourse(tutor: Page, admin: Page, places: number) {
  await publishRefundTerms(admin);
  const mark = randomUUID().slice(0, 8);
  const title = { en: `Made-up course ${mark}`, "zh-HK": `虛構課程${mark}` };
  const slug = `made-up-${mark}`;
  const { subject, type } = algebraDraft;
  let course = await call<Versioned>(tutor, "POST", "/managed-courses", { title, type, subject });
  const { id } = course;
  const modules = algebraDraft.modules.map((module) => ({
    ...module,
    id: randomUUID(),
    lessons: module.lessons.map((lesson) => ({ ...lesson, id: randomUUID() })),
  }));
  const content = { ...algebraDraft, title, slug, modules, tutors: [] };
  course = await call(tutor, "PUT", `/managed-courses/${id}/draft`, { version: course.version, content });
  course = await call(tutor, "POST", `/managed-courses/${id}/actions`, { action: "submit", version: course.version });
  for (const step of [{ action: "approve" }, { action: "publish", publishAt: null }]) {
    course = await call(admin, "POST", `/managed-courses/${id}/actions`, { ...step, version: course.version });
  }
  const day = (count: number) => new Date(Date.now() + count * 86_400_000).toISOString();
  const batch = { ...contentDrafts.batches, courseId: id, places, enrolmentClosesAt: day(20), startsAt: day(21) };
  const made = await call<Versioned>(admin, "POST", "/site-content/batches", { content: batch });
  await call(admin, "POST", `/site-content/batches/${made.id}/actions`, { action: "publish", version: made.version, publishAt: null });
  return { title, slug };
}

/** Plays the payment company's page. `say` tells our server what happened there, as the company would. */
async function playPaymentCompany(page: Page, origin: string) {
  await page.route("https://payments.example.invalid/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Made-up payment page</title>" }));
  let address = "";
  return {
    async arrive() {
      await page.waitForURL("https://payments.example.invalid/**");
      address = page.url();
      return readPaymentPage(address);
    },
    async say(state: SimulatedState) {
      expect((await sendPaymentMessage(origin, AUTH_SECRET!, messageAbout(address, state))).status).toBe(200);
    },
    comeBack: (visitor = page) => visitor.goto(readPaymentPage(address).returnUrl),
  };
}

test("the last place goes to the student who pays, in both languages", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const [tutor, admin, other] = await Promise.all([1, 2, 3].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page, Page];
  await Promise.all([
    newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle),
    newStaff(admin, "admin", "/en/admin/course-approvals", en.courseEditor.approvalsTitle),
    newStudent(page),
    newStudent(other),
  ]);
  const { title, slug } = await publishCourse(tutor, admin, 1);
  const company = await playPaymentCompany(page, baseURL!);

  for (const student of [page, other]) {
    await student.goto(`/en/courses/${slug}`);
    // The seller is named beside the price and in the footer.
    await expect(student.getByText("1 Example Road, Hong Kong")).toHaveCount(2);
    await button(student, buying.addToCart).click();
    await expect(student.getByText(buying.added)).toBeVisible();
  }
  await page.getByRole("link", { name: buying.goToCart }).click();
  await page.getByRole("link", { name: cart.checkout }).click();
  await button(page, "Pay HK$630").click();
  expect(await company.arrive()).toMatchObject({ amountCents: 63_000, currency: "HKD" });

  // The place is kept while the first student pays, so the second cannot buy it.
  await other.goto("/en/cart");
  await expect(other.getByText(cart.problem.batchFull)).toBeVisible();
  await expect(other.getByRole("link", { name: cart.checkout })).toHaveCount(0);

  // Coming back says nothing about the payment.
  await company.comeBack();
  await expect(page.getByText(payment.waitingTitle)).toBeVisible();
  await page.goto("/en/student/my-courses");
  await expect(page.getByText(myCourses.none)).toBeVisible();

  await company.say("failed");
  await company.comeBack();
  await expect(page.getByText(payment.failedTitle)).toBeVisible();
  await button(page, payment.payAgain).click();
  await company.arrive();
  await company.say("processing");
  await company.comeBack();
  await expect(page.getByText(payment.processingTitle)).toBeVisible();
  // The page notices by itself. The company may send a message twice.
  await company.say("paid");
  await company.say("paid");
  await expect(page.getByText(payment.paidTitle)).toBeVisible({ timeout: 15_000 });

  await page.getByRole("link", { name: payment.myCourses }).click();
  await expect(page.getByText(title.en)).toHaveCount(1);
  await page.goto("/zh-HK/student/my-courses");
  await expect(page.getByText(title["zh-HK"])).toBeVisible();
  await page.goto("/zh-HK/student/purchases");
  await page.getByRole("link", { name: /DSE-/ }).click();
  await expect(page.getByRole("main")).toContainText(title["zh-HK"]);
  await expect(page.getByRole("main")).toContainText(zh.orders.state.paid);
  // The order leads to the policy it was made under, and to its one receipt.
  await page.getByRole("link", { name: zh.orders.refundTerms }).last().click();
  await expect(heading(page)).toHaveText("虛構退款條款");
  await expect(page.getByText(zh.orders.newerTerms)).toHaveCount(0);
  await page.getByRole("link", { name: zh.orders.backToOrder }).click();
  const receipt = page.getByRole("link", { name: /^收據 R-/ });
  await expect(receipt).toHaveCount(1);
  await receipt.click();
  await expect(page.getByRole("main")).toContainText(title.en);
  await expect(page.getByRole("main")).toContainText("HK$630");
  await page.goto("/en/student/notifications");
  await expect(page.getByText(/Your payment for order DSE-\S+ is confirmed\./)).toHaveCount(1);
  await page.goto("/en/cart");
  await expect(page.getByText(title.en)).toHaveCount(0);

  await other.goto(`/en/courses/${slug}`);
  await expect(button(other, buying.addToCart)).toHaveCount(0);
  // Another student's order does not exist for this one.
  await company.comeBack(other);
  await expect(other.getByText(en.error.notFound.title)).toBeVisible();
  await expect(other.getByText("HK$630")).toHaveCount(0);
});

test("money that arrives after the student cancelled still gives the course", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const [tutor, admin] = await Promise.all([1, 2].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page];
  await Promise.all([
    newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle),
    newStaff(admin, "admin", "/en/admin/course-approvals", en.courseEditor.approvalsTitle),
    newStudent(page),
  ]);
  const { title, slug } = await publishCourse(tutor, admin, 1);
  const company = await playPaymentCompany(page, baseURL!);
  await page.goto(`/en/courses/${slug}`);
  await button(page, buying.addToCart).click();
  await expect(page.getByText(buying.added)).toBeVisible();
  await page.goto("/en/checkout");
  await button(page, "Pay HK$630").click();
  await company.arrive();
  await company.comeBack();
  await button(page, payment.cancel).click();
  await button(page, payment.cancelYes).click();
  await expect(page.getByText(payment.cancelledTitle)).toBeVisible();
  await company.say("paid");
  await company.comeBack();
  await expect(page.getByText(payment.paidTitle)).toBeVisible();
  await page.goto("/en/student/my-courses");
  await expect(page.getByText(title.en)).toBeVisible();
});

test("a refund takes two people in Finance, and ends the access only when the money is back", async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  const [tutor, admin, first, second] = await Promise.all([1, 2, 3, 4].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page, Page, Page];
  await Promise.all([
    newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle),
    newStaff(admin, "admin", "/en/admin/course-approvals", en.courseEditor.approvalsTitle),
    newStaff(first, "finance", "/en/finance/orders", staffOrders.ordersTitle),
    newStaff(second, "finance", "/en/finance/refunds", staffOrders.refundsTitle),
    newStudent(page),
  ]);
  const { title, slug } = await publishCourse(tutor, admin, 1);
  const company = await playPaymentCompany(page, baseURL!);
  await page.goto(`/en/courses/${slug}`);
  await button(page, buying.addToCart).click();
  await expect(page.getByText(buying.added)).toBeVisible();
  await page.goto("/en/checkout");
  await button(page, "Pay HK$630").click();
  await company.arrive();
  await company.say("paid");
  await company.comeBack();
  await expect(page.getByText(payment.paidTitle)).toBeVisible();

  await page.goto("/en/student/purchases");
  await page.getByRole("link", { name: /DSE-/ }).click();
  await expect(page.getByRole("link", { name: /^Receipt R-/ })).toBeVisible();
  const purchase = page.url();
  const orderId = purchase.split("/").at(-1)!;

  // The student asks. Two people in Finance have the request open, and one of them refuses it.
  await page.getByText(refund.ask, { exact: true }).click();
  await page.getByText(title.en).last().click();
  await choose(page, refund.reason, refund.reasons.notGiven);
  await button(page, refund.send).click();
  await expect(page.getByText(refund.sent)).toBeVisible();
  const [asked] = await asAdministrator("select id from app.refunds where order_id = $1", orderId);
  const askedPage = `/en/finance/refunds/${(asked as { id: string }).id}`;
  for (const finance of [first, second]) {
    await finance.goto(askedPage);
    await button(finance, staffRefunds.refuse).click();
    await field(finance, staffRefunds.note).fill("Talked with the student");
    await field(finance, staffRefunds.message).fill("Please choose another class.");
  }
  await button(first, staffRefunds.refuse).click();
  await expect(first.getByText(staffRefunds.done.refuse)).toBeVisible();
  await button(second, staffRefunds.refuse).click();
  await expect(second.getByText(staffRefunds.state.refused, { exact: true }).first()).toBeVisible();
  await expect(button(second, staffRefunds.refuse)).toHaveCount(0);
  await page.goto(purchase);
  await expect(page.getByText("Please choose another class.")).toBeVisible();

  // Finance starts one after all. The person who started it cannot give the second approval.
  await first.goto(`/en/finance/orders/${orderId}`);
  await first.getByText(staffRefunds.start, { exact: true }).first().click();
  await first.getByRole("textbox", { name: /^Amount for / }).fill("630");
  await field(first, staffRefunds.note).fill("Agreed by phone");
  await button(first, staffRefunds.start).click();
  await expect(first).toHaveURL(/refunds\/[0-9a-f-]+$/);
  await expect(first.getByText(staffRefunds.state.awaitingSecond, { exact: true })).toBeVisible();
  await expect(button(first, staffRefunds.confirm)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(refund.state.processing)).toHaveCount(0);
  await second.goto(first.url());
  await button(second, staffRefunds.confirm).click();
  await field(second, staffRefunds.note).fill("Checked");
  await button(second, staffRefunds.confirm).click();
  await expect(second.getByText(staffRefunds.done.confirm)).toBeVisible();

  // The access stays until the company says that the money went back.
  await page.reload();
  await expect(page.getByText(refund.state.processing)).toBeVisible();
  await page.goto("/en/student/my-courses");
  await expect(page.getByText(title.en)).toBeVisible();
  const refundId = first.url().split("/").at(-1)!;
  const answer = messageAboutRefund(refundId, 63_000, "succeeded");
  for (let time = 0; time < 2; time++) expect((await sendPaymentMessage(baseURL!, AUTH_SECRET!, answer)).status).toBe(200);
  await page.reload();
  await expect(page.getByText(myCourses.none)).toBeVisible();
  await page.goto(purchase);
  await expect(page.getByText(refund.state.refunded, { exact: true })).toBeVisible();
  await page.getByRole("link", { name: /^Credit note / }).click();
  await expect(page.getByRole("main")).toContainText(zh.receipt.paper.creditNote);
  await page.goto("/zh-HK/student/notifications");
  await expect(page.getByText(/退款/).first()).toBeVisible();
  await page.goto("/en/student/notifications");
  for (const kind of ["orderPaid", "refundRefused", "refundPaid"] as const) {
    await expect(page.getByText(notifications.kind[kind].split("{number}")[1]!)).toHaveCount(1);
  }
  await button(page, notifications.markRead).click();
  await expect(button(page, notifications.markRead)).toBeDisabled();

  // The place is free again.
  await page.goto(`/en/courses/${slug}`);
  await expect(button(page, buying.addToCart)).toBeVisible();
});

test("a coupon made by Marketing is used once, and support answers about the order", async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  const [tutor, admin, marketing, support] = await Promise.all([1, 2, 3, 4].map(() => inNewBrowser(browser, baseURL!))) as [Page, Page, Page, Page];
  await Promise.all([
    newStaff(tutor, "tutor", "/en/tutor/course-builder", en.courseEditor.listTitle),
    newStaff(admin, "admin", "/en/admin/course-approvals", en.courseEditor.approvalsTitle),
    newStaff(marketing, "marketing", "/en/marketing/coupons", coupons.title),
    newStaff(support, "support", "/en/support-desk/tickets", staffTickets.title),
    newStudent(page),
  ]);
  const { title, slug } = await publishCourse(tutor, admin, 2);
  const code = `TEN-${randomUUID().slice(0, 8).toUpperCase()}`;
  await button(marketing, coupons.new).click();
  await field(marketing, coupons.code).fill(code.toLowerCase());
  await field(marketing, coupons.name).fill("Made-up offer");
  await marketing.getByLabel("Percentage, from 1 to").fill("10");
  await marketing.getByLabel(coupons.starts).fill("2026-01-01T00:00");
  await marketing.getByLabel(coupons.ends).fill("2036-01-01T00:00");
  await button(marketing, coupons.save).click();
  await expect(said(marketing, coupons.saved)).toBeVisible();

  const company = await playPaymentCompany(page, baseURL!);
  await page.goto(`/en/courses/${slug}`);
  await button(page, buying.addToCart).click();
  await expect(page.getByText(buying.added)).toBeVisible();
  await page.goto("/en/cart");
  await field(page, cart.coupon).fill(code);
  await button(page, cart.useCoupon).click();
  await expect(said(page, `Coupon ${code} is used.`)).toBeVisible();
  await page.getByRole("link", { name: cart.checkout }).click();
  await button(page, "Pay HK$567").click();
  expect(await company.arrive()).toMatchObject({ amountCents: 56_700 });
  await company.say("paid");
  await company.comeBack();
  await expect(page.getByText(payment.paidTitle)).toBeVisible();
  await marketing.reload();
  await expect(marketing.getByRole("listitem").filter({ hasText: code }).getByText("Used 1 time")).toBeVisible();

  await page.goto("/en/student/purchases");
  await page.getByRole("link", { name: /DSE-/ }).click();
  await page.getByRole("link", { name: orders.help }).click();
  const subject = `Where is it ${code}?`;
  await choose(page, tickets.topic, tickets.topics.access);
  await field(page, tickets.subject).fill(subject);
  await field(page, tickets.message).fill("I cannot find my course.");
  await button(page, tickets.send).click();
  await expect(heading(page)).toHaveText(subject);

  await support.reload();
  await support.getByRole("link", { name: subject }).click();
  await button(support, staffTickets.take).click();
  await expect(said(support, staffTickets.done.take)).toBeVisible();
  await support.getByRole("tab", { name: staffTickets.writeNote }).click();
  await field(support, staffTickets.writeNote).fill("Only for staff.");
  await button(support, staffTickets.saveNote).click();
  await expect(said(support, staffTickets.savedNote)).toBeVisible();
  await support.getByRole("tab", { name: staffTickets.replyTo }).click();
  await field(support, staffTickets.replyTo).fill("It is in My Courses.");
  await button(support, staffTickets.sendReply).click();
  await expect(said(support, staffTickets.sentReply)).toBeVisible();

  await page.reload();
  await expect(page.getByText("It is in My Courses.")).toBeVisible();
  await expect(page.getByText("Only for staff.")).toHaveCount(0);
  const ticket = page.url();
  await page.goto("/en/student/notifications");
  await expect(page.getByText(/Support answered ticket/)).toHaveCount(1);
  await page.goto(ticket);
  await button(page, tickets.close).click();
  await expect(said(page, tickets.closed)).toBeVisible();
  await page.goto("/zh-HK/student/my-courses");
  await expect(page.getByText(title["zh-HK"])).toBeVisible();
});
