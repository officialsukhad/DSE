import { expect, type Page } from "@playwright/test";
import { en } from "../src/i18n/messages/en";
import { zhHK as zh } from "../src/i18n/messages/zh-HK";
import type { Locale } from "../src/i18n/locales";
import { exampleIds, examplePage } from "../tests/support/catalogue-examples";
import {
  commerceIds,
  exampleCartItem,
  exampleEnrolment,
  exampleNotification,
  exampleOwnedCourse,
  examplePaymentUrl,
  exampleReceipt,
  exampleSeller,
  exampleTicket,
  paidOrder,
  unpaidOrder,
} from "../tests/support/commerce-examples";
import type { CommerceServer } from "./support/commerce-server";
import { alert, button, choose, defaultEmail, field, heading, signIn } from "./support/identity-pages";
import { password } from "./support/identity-server";
import { expectAccessible, expectFits, test } from "./support/site-test";

const { buying, cart, checkout, payment, orders, refund, myCourses, notifications, tickets } = en;
const algebra = "/en/courses/example-algebra-s6";
const orderPage = `/en/checkout/${commerceIds.order}`;
const purchase = `/en/student/purchases/${commerceIds.order}`;
const said = (page: Page, text: string) => page.getByRole("main").getByRole("status").filter({ hasText: text });
const total = (page: Page) => page.getByRole("region", { name: cart.summary });

/** Nothing answers at the payment company's made-up address, so this plays its page. */
async function playPaymentCompany(page: Page) {
  await page.route("https://payments.example.invalid/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Made-up payment page</title>" }),
  );
}
const fillCart = (site: CommerceServer) => {
  site.inCart = [{ courseId: exampleIds.algebra, list: "items", batchId: exampleIds.batch }];
};

test.describe("the course page", () => {
  test("adds the course with its class to the cart", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.enrolment = exampleEnrolment;
    await page.goto(algebra);
    await expect(page.getByText("3 places left").first()).toBeVisible();
    await expect(button(page, en.coursePage.joinWaitlist)).toHaveCount(0);
    await button(page, buying.addToCart).click();
    await expect(said(page, buying.added)).toBeVisible();
    expect(site.inCart).toEqual([{ courseId: exampleIds.algebra, list: "items", batchId: exampleIds.batch }]);
    await expectAccessible(page);
    await page.getByRole("link", { name: buying.goToCart }).click();
    await expect(heading(page)).toHaveText(cart.title);
  });

  for (const [locale, words] of [["en", en], ["zh-HK", zh]] as const) {
    test(`sells a course that has no class, and never mentions one, in ${locale}`, async ({ page, site, signedInAs }) => {
      signedInAs("student");
      site.hasClasses = false;
      site.enrolment = { ...exampleEnrolment, batches: [] };
      const detail = site.detail;
      site.detail = (slug, asked) => {
        const course = detail(slug, asked);
        return course && { ...course, batches: [] };
      };
      const expectNoClass = async () => {
        for (const text of [words.buying.batch, words.coursePage.batches, words.buying.chooseBatch, words.cart.problem.batchNeeded]) {
          await expect(page.getByRole("main").getByText(text, { exact: true })).toHaveCount(0);
        }
      };
      await playPaymentCompany(page);
      await page.goto(`/${locale}/courses/example-algebra-s6`);
      await button(page, words.buying.addToCart).click();
      await expect(said(page, words.buying.added)).toBeVisible();
      expect(site.inCart).toEqual([{ courseId: exampleIds.algebra, list: "items", batchId: null }]);
      await expectNoClass();
      await page.getByRole("link", { name: words.buying.goToCart }).click();
      await expect(heading(page)).toHaveText(words.cart.title);
      await expectNoClass();
      await page.getByRole("link", { name: words.cart.checkout }).click();
      await expect(page.getByText(words.checkout.accessFrom)).toBeVisible();
      await expectNoClass();
      await page.getByRole("main").getByRole("button", { name: /HK\$630/ }).click();
      await page.waitForURL(examplePaymentUrl);
    });
  }

  test("keeps the classes chosen in the cart when a bundle is added again", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    const detail = site.detail;
    site.detail = (slug, locale) => {
      const course = detail(slug, locale);
      return course && { ...course, type: "bundle", batches: [], bundledCourses: [{ slug: "example-part", title: "Example part" }] };
    };
    site.enrolment = { ...exampleEnrolment, batches: [] };
    await page.goto(algebra);
    site.loseNext("GET /cart");
    await button(page, buying.addToCart).click();
    await expect(alert(page)).toContainText(en.error.timeout.title);
    expect(site.requestsTo(`PUT /cart/items/${exampleIds.algebra}`)).toHaveLength(0);
    await button(page, buying.addToCart).click();
    await expect(said(page, buying.added)).toBeVisible();
    expect(site.inCart).toEqual([{ courseId: exampleIds.algebra, list: "items", batchId: exampleIds.batch }]);
  });

  test("offers the waitlist and no cart when the last place is gone", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.enrolment = { ...exampleEnrolment, enrolment: "full", batches: [{ id: exampleIds.batch, enrolment: "full", placesLeft: 0 }] };
    await page.goto(algebra);
    await expect(button(page, en.coursePage.joinWaitlist)).toBeVisible();
    await expect(button(page, buying.addToCart)).toHaveCount(0);
  });

  test("sends a visitor to sign in and back", async ({ page, site }) => {
    site.enrolment = exampleEnrolment;
    site.identity.addAccount({ email: defaultEmail, workspaces: ["student"] });
    await page.goto(algebra);
    await button(page, buying.signInToBuy).click();
    await signIn(page);
    await expect(page).toHaveURL(new RegExp(`${algebra}$`));
    await expect(button(page, buying.addToCart)).toBeVisible();
  });

  test("tells staff that only students can buy", async ({ page, site, signedInAs }) => {
    signedInAs("finance");
    site.enrolment = exampleEnrolment;
    await page.goto(algebra);
    await expect(page.getByText(buying.studentsOnly)).toBeVisible();
  });
});

test.describe("the cart", () => {
  test("moves courses between the lists, takes a coupon and follows the server's total", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    site.inCart.push({ courseId: exampleIds.cells, list: "items", batchId: null });
    site.hiddenCount = 1;
    await page.goto("/en/cart");
    await expect(total(page)).toContainText("HK$1,110.50");
    await expect(page.getByText("1 course is no longer available")).toBeVisible();

    await button(page, "Save for later: Example cells crash course").click();
    await expect(total(page)).toContainText("HK$630");
    await expect(page.getByRole("region", { name: cart.later })).toContainText("Example cells crash course");

    await field(page, cart.coupon).fill("no");
    await button(page, cart.useCoupon).click();
    await expect(page.getByText(cart.couponFormat)).toBeVisible();
    expect(site.requestsTo("PUT /cart/coupon")).toHaveLength(0);
    await field(page, cart.coupon).fill("wrong-code");
    await button(page, cart.useCoupon).click();
    await expect(said(page, "Coupon WRONG-CODE is not valid")).toBeVisible();
    await button(page, "Remove coupon WRONG-CODE").click();
    await field(page, cart.coupon).fill("example10");
    await button(page, cart.useCoupon).click();
    await expect(said(page, "Coupon EXAMPLE10 is used.")).toBeVisible();
    await expect(total(page)).toContainText("HK$567");
    await expectAccessible(page);
    await page.getByRole("link", { name: cart.checkout }).click();
    await expect(heading(page)).toHaveText(checkout.title);
  });

  test("asks for a class, and offers no checkout until there is one", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    site.inCart[0]!.batchId = null;
    await page.goto("/en/cart");
    await expect(page.getByText(cart.problem.batchNeeded)).toBeVisible();
    await expect(page.getByRole("link", { name: cart.checkout })).toHaveCount(0);
    await choose(page, "Class for", "3 places left");
    await expect(page.getByRole("link", { name: cart.checkout })).toBeVisible();
    await expect(page.getByText(cart.problem.batchNeeded)).toHaveCount(0);
  });

  test("still saves a course for later when its chosen class was withdrawn", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    site.courseChange = { parts: [{ ...exampleCartItem("en").parts[0]!, batches: [] }] };
    await page.goto("/en/cart");
    await page.getByRole("button", { name: /^Save for later: / }).click();
    await expect(page.getByRole("region", { name: cart.later }).getByRole("listitem")).toHaveCount(1);
    expect(site.inCart).toEqual([{ courseId: exampleIds.algebra, list: "later", batchId: null }]);
  });

  test("keeps the cart as it was when a change does not arrive", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    await page.goto("/en/cart");
    site.refuseNext(`DELETE /cart/items/${exampleIds.algebra}`, "INTERNAL");
    await page.getByRole("button", { name: /^Remove / }).click();
    await expect(alert(page)).toBeVisible();
    await expect(total(page)).toContainText("HK$630");
    await page.getByRole("button", { name: /^Remove / }).click();
    await expect(page.getByText(cart.emptyTitle)).toBeVisible();
  });

  test("belongs to a student", async ({ page, signedInAs, site }) => {
    await page.goto("/en/cart");
    await expect(page.getByText(cart.signedOutTitle)).toBeVisible();
    expect(site.requestsTo("GET /cart")).toHaveLength(0);
    signedInAs("support");
    await page.reload();
    await expect(page.getByText(buying.studentsOnly)).toBeVisible();
  });
});

test.describe("the checkout", () => {
  test("pays the agreed total once, however often Pay is pressed", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    site.coupon = { code: "EXAMPLE10", problem: null };
    await playPaymentCompany(page);
    await page.goto("/en/checkout");
    await expect(page.getByText(checkout.accessFor)).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: checkout.privacyPolicy })).toHaveAttribute("href", "/en/policies/privacy");
    await expectAccessible(page);
    const release = site.hold("/checkout");
    const pay = button(page, "Pay HK$567");
    await pay.dblclick();
    await pay.click();
    release();
    await page.waitForURL(examplePaymentUrl);
    const sent = site.requestsTo("POST /checkout");
    expect(sent).toHaveLength(1);
    // No price leaves the browser.
    expect(Object.keys(sent[0]!.body as object).sort()).toEqual(["locale", "quote"]);
  });

  test("asks again when the price has changed, and pays nothing before", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    await playPaymentCompany(page);
    await page.goto("/en/checkout");
    const pay = button(page, "Pay HK$630");
    await expect(pay).toBeVisible();
    site.courseChange = { priceCents: 70_000 };
    const release = site.hold("/cart?locale=en");
    await pay.click();
    await expect.poll(() => site.requestsTo("GET /cart").length).toBe(2);
    // The general message would only be replaced a moment later.
    await expect(page.getByText(en.error.conflict.title)).toHaveCount(0);
    release();
    await expect(alert(page)).toContainText("was HK$630 and is now HK$700");
    await expect(alert(page).locator("[tabindex='-1']")).toBeFocused();
    expect(site.order).toBeNull();
    await expectAccessible(page);
    await button(page, "Pay HK$700").click();
    await page.waitForURL(examplePaymentUrl);
  });

  test("points to an earlier order that is still being paid", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    site.order = (locale) => ({ ...unpaidOrder(locale), payment: { state: "processing", method: "fps" }, canPay: false, canCancel: false });
    await page.goto("/en/checkout");
    await button(page, "Pay HK$630").click();
    await expect(alert(page)).toContainText(checkout.stillPaying);
    await page.getByRole("link", { name: checkout.openEarlier }).click();
    await expect(page.getByText(payment.processingTitle)).toBeVisible();
  });

  test("sends the same order again when the reply is lost", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    await playPaymentCompany(page);
    await page.goto("/en/checkout");
    site.loseNext("POST /checkout");
    await button(page, "Pay HK$630").click();
    await expect(alert(page)).toContainText(en.error.timeout.title);
    await button(page, "Pay HK$630").click();
    await page.waitForURL(examplePaymentUrl);
    const keys = site.requestsTo("POST /checkout").map(({ key }) => key);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
  });

  test("offers Pay again when the payment page never opens", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    await page.clock.install();
    // With this reply the browser stays where it is, as when the student presses Stop.
    await page.route("https://payments.example.invalid/**", (route) => route.fulfill({ status: 204 }));
    await page.goto("/en/checkout");
    await button(page, "Pay HK$630").click();
    await expect(page.getByText(checkout.leaving)).toBeVisible();
    await page.clock.runFor(16_000);
    await expect(page.getByText(checkout.leaving)).toHaveCount(0);
    await expect(page.getByRole("link", { name: checkout.openEarlier })).toBeVisible();
    await playPaymentCompany(page);
    await button(page, "Pay HK$630").click();
    await page.waitForURL(examplePaymentUrl);
  });

  test("shows that buying is closed", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    site.isOpen = false;
    await page.goto("/en/checkout");
    await expect(page.getByText(cart.closed)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Pay / })).toHaveCount(0);
  });

  test("lets a student sign in again without leaving the page", async ({ page, context, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    await playPaymentCompany(page);
    await page.goto("/en/checkout");
    await expect(button(page, "Pay HK$630")).toBeVisible();
    site.identity.endSession(context);
    await button(page, "Pay HK$630").click();
    const dialog = page.getByRole("dialog");
    await field(dialog, en.identity.email).fill(defaultEmail);
    await dialog.getByLabel(en.identity.password, { exact: true }).fill(password);
    await button(dialog, en.action.signIn).click();
    // What was pressed before is sent now.
    await page.waitForURL(examplePaymentUrl);
  });
});

test.describe("after paying", () => {
  test("waits for the server, whatever the address says, then opens the course", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.order = unpaidOrder;
    await page.goto(`${orderPage}?result=success`);
    await expect(said(page, payment.waitingTitle)).toBeVisible();
    await expect(page.getByRole("link", { name: payment.myCourses })).toHaveCount(0);
    site.order = paidOrder;
    await expect(said(page, payment.paidTitle)).toBeVisible({ timeout: 10_000 });
    await expect(button(page, payment.payAgain)).toHaveCount(0);
    await expectAccessible(page);
    const asked = site.requestsTo(`GET /orders/${commerceIds.order}`).length;
    await page.waitForTimeout(2500);
    expect(site.requestsTo(`GET /orders/${commerceIds.order}`)).toHaveLength(asked);
    await page.getByRole("link", { name: payment.seeReceipt }).click();
    await expect(page).toHaveURL(new RegExp(`/en/receipts/${commerceIds.receipt}$`));
  });

  test("stops asking after two minutes, and looks again when asked", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.order = unpaidOrder;
    await page.clock.install();
    await page.goto(orderPage);
    await expect(said(page, payment.waitingTitle)).toBeVisible();
    for (let passed = 0; passed < 130; passed += 5) {
      await page.clock.runFor(5000);
      await page.waitForTimeout(20);
    }
    await expect(said(page, payment.stopped)).toBeVisible();
    site.order = paidOrder;
    await button(page, payment.checkAgain).click();
    await expect(said(page, payment.paidTitle)).toBeVisible();
  });

  test("tries a failed payment again", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.order = (locale) => ({ ...unpaidOrder(locale), payment: { state: "failed", method: "visa" } });
    await playPaymentCompany(page);
    await page.goto(orderPage);
    await expect(said(page, payment.failedTitle)).toBeVisible();
    await button(page, payment.payAgain).click();
    await page.waitForURL(examplePaymentUrl);
  });

  test("sends the student back to the cart when too little time is left", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.order = (locale) => ({ ...unpaidOrder(locale), payment: { state: "failed", method: "visa" }, canPay: false });
    await page.goto(orderPage);
    await expect(said(page, payment.tooLate)).toBeVisible();
    await expect(page.getByRole("link", { name: payment.backToCart })).toBeVisible();
  });

  test("cancels only after asking", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.order = unpaidOrder;
    await page.goto(orderPage);
    await button(page, payment.cancel).press("Enter");
    await expect(button(page, payment.cancelNo)).toBeFocused();
    await button(page, payment.cancelNo).press("Enter");
    await expect(button(page, payment.cancel)).toBeFocused();
    expect(site.requestsTo(`POST /orders/${commerceIds.order}/cancel`)).toHaveLength(0);
    await button(page, payment.cancel).click();
    await button(page, payment.cancelYes).click();
    await expect(said(page, payment.cancelledTitle)).toBeVisible();
  });

  for (const [state, title] of [
    ["expired", payment.expiredTitle],
    ["underReview", payment.underReviewTitle],
  ] as const) {
    test(`explains an order that is ${state}`, async ({ page, site, signedInAs }) => {
      signedInAs("student");
      site.order = (locale) => ({ ...unpaidOrder(locale), state, payBefore: null, canPay: false, canCancel: false });
      await page.goto(orderPage);
      await expect(said(page, title)).toBeVisible();
      await expect(button(page, payment.payAgain)).toHaveCount(0);
    });
  }

  test("shows someone else's order as not found", async ({ page, signedInAs }) => {
    signedInAs("student");
    await page.goto(orderPage);
    await expect(page.getByText(en.error.notFound.title)).toBeVisible();
  });
});

test.describe("purchases", () => {
  test("asks for a refund and takes it back", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.order = paidOrder;
    await page.goto("/en/student/purchases");
    await page.getByRole("link", { name: /^Order DSE-/ }).click();
    await page.getByText(refund.ask, { exact: true }).click();
    await expect(page.getByRole("main").getByRole("link", { name: orders.refundTerms }).first()).toHaveAttribute("href", `/en/student/purchases/${commerceIds.order}/refund-terms`);
    await button(page, refund.send).click();
    await expect(page.getByText(refund.chooseCourse)).toBeVisible();
    await page.getByRole("group", { name: refund.courses }).getByText("Algebra").click();
    await choose(page, refund.reason, refund.reasons.wrongCourse);
    await expectAccessible(page);
    await button(page, refund.send).click();
    await expect(said(page, refund.sent)).toBeFocused();
    await expect(page.getByText(refund.state.requested)).toBeVisible();
    await button(page, refund.withdraw).click();
    await expect(said(page, refund.withdrawn)).toBeVisible();
    await expect(page.getByText(refund.state.withdrawn, { exact: true })).toBeVisible();
  });

  test("names a payment that is returned whole", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    const returned = {
      id: commerceIds.refund,
      state: "processing" as const,
      lineIds: [],
      reason: null,
      amountCents: 56_700,
      message: null,
      requestedAt: "2027-01-05T03:00:00.000Z",
      endedAt: null,
    };
    site.order = (locale) => ({ ...paidOrder(locale), refunds: [returned] });
    await page.goto(purchase);
    await expect(page.getByText(refund.wholePayment)).toBeVisible();
    await expect(button(page, refund.withdraw)).toHaveCount(0);
  });

  test("shows a receipt in both languages, and prints only the paper", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.receipt = exampleReceipt;
    await page.goto(`/en/receipts/${commerceIds.receipt}`);
    const paper = page.getByRole("article");
    for (const text of [en.receipt.paper.receipt, zh.receipt.paper.receipt, "HK$567", "示例教育（虛構）", "R-EXAMPLE1"]) {
      await expect(paper).toContainText(text);
    }
    await expectAccessible(page);
    await page.emulateMedia({ media: "print" });
    await expect(paper).toBeVisible();
    await expect(page.getByRole("banner")).toBeHidden();
    await expect(page.getByRole("contentinfo")).toBeHidden();
    await expect(button(page, en.receipt.print)).toBeHidden();
    await expect(heading(page)).toBeHidden();
  });

  test("lists courses and news", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.owned = (locale) => [exampleOwnedCourse(locale)];
    site.notifications = [exampleNotification];
    await page.goto("/en/student/my-courses");
    await expect(page.getByRole("list", { name: myCourses.title })).toContainText("4 January 2028");
    await page.getByRole("link", { name: en.nav.notifications }).first().click();
    await expect(page.getByText(notifications.unread, { exact: true })).toBeVisible();
    await button(page, notifications.markRead).click();
    await expect(page.getByText(notifications.unread, { exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: /is confirmed/ }).click();
    await expect(page).toHaveURL(new RegExp(`${purchase}$`));
  });
});

test("a student writes to support about an order, answers and closes", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.order = paidOrder;
  await page.goto(purchase);
  await page.getByRole("link", { name: orders.help }).click();
  await expect(page.getByText("About order DSE-EXAMPLE1")).toBeVisible();
  await button(page, tickets.send).click();
  await expect(page.getByText(en.form.required).first()).toBeVisible();
  await choose(page, tickets.topic, tickets.topics.access);
  await field(page, tickets.subject).fill("Where is it?");
  await field(page, tickets.message).fill("First line.\nSecond line.");
  await button(page, tickets.send).click();
  await expect(heading(page)).toHaveText("Where is it?");
  await expect(page.getByText("First line.")).toBeVisible();
  await expectAccessible(page);
  await field(page, tickets.reply).fill("One more thing.");
  await button(page, tickets.send).click();
  await expect(said(page, tickets.sent)).toBeVisible();
  await expect(field(page, tickets.reply)).toHaveValue("");
  await button(page, tickets.close).click();
  await expect(said(page, tickets.closed)).toBeVisible();
  await expect(page.getByText(tickets.closedNote)).toBeVisible();
});

test("what is typed stays when the language changes, and the page follows it", async ({ page, site, signedInAs }) => {
  signedInAs("student");
  site.ticket = exampleTicket;
  await page.goto(`/en/student/tickets/${commerceIds.ticket}`);
  await field(page, tickets.reply).fill("Not sent yet");
  await page.getByRole("banner").getByRole("link", { name: en.locale.zhHK }).click();
  await expect(field(page, zh.tickets.reply)).toHaveValue("Not sent yet");
});

test.describe("the seller", () => {
  const { name, address } = exampleSeller;

  test("is named beside every price, in the page's language", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    fillCart(site);
    const footer = page.getByRole("contentinfo");
    await page.goto(algebra);
    for (const place of [footer, page.getByRole("complementary", { name: en.coursePage.price })]) {
      await expect(place.getByText(name.en)).toContainText(address.en);
    }
    await page.goto("/zh-HK/checkout");
    for (const place of [footer, page.getByRole("region", { name: zh.cart.summary })]) {
      await expect(place.getByText(name["zh-HK"])).toContainText(address["zh-HK"]);
    }
  });

  test("is left out until its details are set", async ({ page, site }) => {
    site.seller = null;
    const answered = page.waitForResponse("**/api/v1/seller");
    await page.goto(algebra);
    await answered;
    await expect(heading(page)).toBeVisible();
    await expect(page.getByText(buying.seller)).toHaveCount(0);
  });
});

test.describe("the refund policy of an order", () => {
  const address = `${purchase}/refund-terms`;

  test("is the one it was made under, and says when there is a newer one", async ({ page, site, signedInAs }) => {
    signedInAs("student");
    site.order = paidOrder;
    const policy = (version: number) => (locale: Locale) => ({ ...examplePage(locale), key: "refunds" as const, version, summary: `Rule ${version}` });
    site.refundTerms = policy(1);
    site.pages = (locale) => [policy(1)(locale)];
    await page.goto(purchase);
    await page.getByRole("link", { name: orders.refundTerms }).last().click();
    await expect(page.getByText("Rule 1", { exact: true })).toBeVisible();
    await expect(page.getByText(/version 1, published/)).toBeVisible();
    await expect(page.getByText(orders.newerTerms)).toHaveCount(0);

    site.pages = (locale) => [policy(2)(locale)];
    await page.reload();
    await expect(page.getByText(orders.newerTerms)).toBeVisible();
    await expect(page.getByText("Rule 1", { exact: true })).toBeVisible();
    await expect(page.getByText("Rule 2")).toHaveCount(0);
    await expect(page.getByRole("link", { name: orders.readNewerTerms })).toHaveAttribute("href", "/en/policies/refunds");
  });

  test("of someone else is not found", async ({ page, signedInAs }) => {
    signedInAs("student");
    await page.goto(address);
    await expect(page.getByRole("main")).toContainText(en.error.notFound.title);
  });
});

test.describe("on a small phone, in both languages", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const locale of ["en", "zh-HK"] as const) {
    test(`nothing is too wide in ${locale}`, async ({ page, site, signedInAs }) => {
      signedInAs("student");
      fillCart(site);
      site.inCart.push({ courseId: exampleIds.cells, list: "later", batchId: null });
      site.coupon = { code: "EXAMPLE10", problem: null };
      site.order = paidOrder;
      site.receipt = exampleReceipt;
      site.owned = (language) => [exampleOwnedCourse(language)];
      site.notifications = [exampleNotification];
      site.ticket = exampleTicket;
      const texts = locale === "en" ? en : zh;
      for (const [path, shown] of [
        ["/cart", texts.cart.summary],
        ["/checkout", texts.checkout.waysToPay],
        [`/checkout/${commerceIds.order}`, texts.payment.paidTitle],
        ["/student/purchases", texts.orders.state.paid],
        [`/student/purchases/${commerceIds.order}`, texts.refund.ask],
        [`/student/purchases/${commerceIds.order}/refund-terms`, texts.orders.backToOrder],
        [`/receipts/${commerceIds.receipt}`, texts.receipt.print],
        ["/student/my-courses", texts.myCourses.state.active],
        ["/student/notifications", texts.notifications.unread],
        ["/student/tickets", texts.tickets.state.open],
        [`/student/tickets?order=${commerceIds.order}`, texts.tickets.privacyPolicy],
        [`/student/tickets/${commerceIds.ticket}`, texts.tickets.close],
      ] as const) {
        await page.goto(`/${locale}${path}`);
        await expect(page.getByRole("main").getByText(shown, { exact: true }).filter({ visible: true }).first()).toBeVisible();
        await expectFits(page);
        await expectAccessible(page);
      }
    });
  }
});
