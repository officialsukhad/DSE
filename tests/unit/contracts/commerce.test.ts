import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as commerce from "../../../src/contracts/commerce";
import * as staff from "../../../src/contracts/commerce-staff";
import * as tickets from "../../../src/contracts/tickets";
import { locales } from "../../../src/i18n/locales";
import * as examples from "../../support/commerce-examples";

const { commerceIds, exampleCart, exampleCoupon, exampleReceipt, paidOrder, unpaidOrder } = examples;
const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe("the shared examples", () => {
  it.each(locales)("are valid replies in %s, and are not changed by checking them", (locale) => {
    const replies = [
      [commerce.cartSchema, exampleCart(locale)],
      [commerce.cartSchema, examples.emptyCart],
      [commerce.orderSchema, unpaidOrder(locale)],
      [commerce.orderSchema, paidOrder(locale)],
      [commerce.ownedCourseSchema, examples.exampleOwnedCourse(locale)],
      [commerce.courseEnrolmentSchema, examples.exampleEnrolment],
      [commerce.receiptSchema, exampleReceipt],
      [commerce.sellerResponseSchema, { seller: examples.exampleSeller }],
      [commerce.sellerResponseSchema, { seller: null }],
      [commerce.notificationSchema, examples.exampleNotification],
      [staff.managedOrderSchema, examples.exampleManagedOrder],
      [staff.managedPaymentSchema, examples.exampleManagedPayment],
      [staff.managedRefundSchema, examples.exampleManagedRefund],
      [staff.couponSchema, exampleCoupon],
      [staff.failedEmailSchema, examples.exampleFailedEmail],
      [tickets.ticketSchema, examples.exampleTicket],
      [tickets.managedTicketSchema, examples.exampleManagedTicket],
      [tickets.managedTicketSchema, examples.takenTicket],
    ] as const;
    for (const [schema, reply] of replies) expect(schema.parse(reply)).toEqual(reply);
  });

  it("are the purchase of W01", () => {
    expect(paidOrder("en")).toMatchObject({ subtotalCents: 63_000, discountCents: 6_300, totalCents: 56_700 });
  });

  it("are never imported by the app", () => {
    const importers = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && readFileSync(join("src", file), "utf8").includes("commerce-examples"),
    );
    expect(importers).toEqual([]);
  });
});

describe("amounts", () => {
  it.each([
    ["a cart", commerce.cartSchema, exampleCart("en")],
    ["an order", commerce.orderSchema, paidOrder("en")],
    ["a receipt", commerce.receiptSchema, exampleReceipt],
  ] as const)("have to add up in %s", (_, schema, reply) => {
    expect(accepts(schema, { ...reply, totalCents: reply.totalCents + 1 })).toBe(false);
    expect(accepts(schema, { ...reply, subtotalCents: reply.subtotalCents + 1, totalCents: reply.totalCents + 1 })).toBe(false);
  });

  it("never pay back more than was paid for a course", () => {
    const order = paidOrder("en");
    const withRefund = (refundedCents: number) => ({
      ...order,
      refundedCents,
      lines: order.lines.map((line) => ({ ...line, refundedCents })),
    });
    expect(accepts(commerce.orderSchema, withRefund(56_700))).toBe(true);
    expect(accepts(commerce.orderSchema, withRefund(56_701))).toBe(false);
  });
});

describe("a cart", () => {
  it("cannot be bought while something in it has a problem", () => {
    const cart = exampleCart("en");
    const items = cart.items.map((item) => ({ ...item, problems: ["batchFull"] }));
    expect(accepts(commerce.cartSchema, { ...cart, items })).toBe(false);
    expect(accepts(commerce.cartSchema, { ...cart, items, quote: null })).toBe(true);
  });

  it("takes one batch for each course, and no price", () => {
    const batch = { courseId: commerceIds.line, batchId: commerceIds.order };
    expect(accepts(commerce.cartItemRequestSchema, { list: "items", batches: [batch] })).toBe(true);
    expect(accepts(commerce.cartItemRequestSchema, { list: "items", batches: [batch, batch] })).toBe(false);
    expect(accepts(commerce.cartItemRequestSchema, { list: "items", batches: [], priceCents: 1 })).toBe(false);
  });

  it("reads a coupon code whatever its case", () => {
    expect(commerce.couponRequestSchema.parse({ code: " example10 " })).toEqual({ code: "EXAMPLE10" });
  });
});

describe("a checkout", () => {
  const request = { quote: examples.exampleQuote, locale: "en" };

  it.each([["a total", { totalCents: 1 }], ["a student", { studentId: commerceIds.order }]])("refuses %s chosen by the sender", (_, extra) => {
    expect(accepts(commerce.checkoutRequestSchema, request)).toBe(true);
    expect(accepts(commerce.checkoutRequestSchema, { ...request, ...extra })).toBe(false);
  });

  it.each(["http://payments.example.invalid/pay", "javascript:alert(1)", "/en"])("never sends a student to %s", (url) => {
    expect(accepts(commerce.paymentPageSchema, { orderId: commerceIds.order, url: examples.examplePaymentUrl })).toBe(true);
    expect(accepts(commerce.paymentPageSchema, { orderId: commerceIds.order, url })).toBe(false);
  });
});

describe("the seller", () => {
  it.each([
    ["a Chinese name", { name: { en: "Example Education" } }],
    ["an address", { address: undefined }],
    ["an empty address", { address: { en: "", "zh-HK": "" } }],
  ])("is never shown without %s", (_, change) => {
    expect(accepts(commerce.sellerResponseSchema, { seller: { ...examples.exampleSeller, ...change } })).toBe(false);
  });
});

describe("a coupon", () => {
  const settings = Object.fromEntries(
    Object.entries(exampleCoupon).filter(([key]) => !["id", "version", "state", "usedCount", "codeFixed"].includes(key)),
  );

  it("can be created from its settings", () => {
    expect(accepts(staff.createCouponRequestSchema, settings)).toBe(true);
  });

  it.each([
    ["makes a course free", { discount: { kind: "percent", percent: 100 } }],
    ["ends before it starts", { endsAt: settings.startsAt }],
    ["is for no course", { courseIds: [] }],
  ])("is refused when it %s", (_, change) => {
    expect(accepts(staff.createCouponRequestSchema, { ...settings, ...change })).toBe(false);
  });
});

describe("a refund", () => {
  const approve = {
    action: "approve",
    version: 1,
    lines: [{ lineId: commerceIds.line, amountCents: 56_700 }],
    note: "Agreed",
    message: null,
  };

  it("needs a note from staff", () => {
    expect(accepts(staff.refundActionRequestSchema, approve)).toBe(true);
    expect(accepts(staff.refundActionRequestSchema, { ...approve, note: " " })).toBe(false);
  });

  it("tells the student why it is refused", () => {
    expect(accepts(staff.refundActionRequestSchema, { action: "refuse", version: 1, note: "Too late", message: null })).toBe(false);
  });

  it("shows a student no decision that waits for a second person", () => {
    const refund = {
      id: commerceIds.refund,
      state: "requested",
      lineIds: [commerceIds.line],
      reason: "other",
      amountCents: null,
      message: null,
      requestedAt: "2027-01-05T03:00:00.000Z",
      endedAt: null,
    };
    const withRefund = (change: object) => ({ ...paidOrder("en"), refunds: [{ ...refund, ...change }] });
    expect(accepts(commerce.orderSchema, withRefund({}))).toBe(true);
    expect(accepts(commerce.orderSchema, withRefund({ amountCents: 56_700 }))).toBe(false);
    expect(accepts(commerce.orderSchema, withRefund({ message: "Agreed" }))).toBe(false);
  });

  it.each(["wrongAmount", "paidTwice"])("is the only way to settle a payment that is %s", (reason) => {
    const withActions = (actions: string[]) => ({
      ...examples.exampleManagedOrder,
      needsReview: true,
      reviews: [{ paymentId: commerceIds.payment, reason, since: "2027-01-05T03:00:00.000Z", actions }],
    });
    expect(accepts(staff.managedOrderSchema, withActions(["payBack"]))).toBe(true);
    expect(accepts(staff.managedOrderSchema, withActions(["giveAccess", "payBack"]))).toBe(false);
  });

  it("names each course once", () => {
    expect(accepts(staff.refundActionRequestSchema, { ...approve, lines: [...approve.lines, ...approve.lines] })).toBe(false);
  });

  it("never shows a student that a second approval is awaited, or that sending it failed", () => {
    expect(commerce.refundStates).not.toContain("awaitingSecond");
    expect(commerce.refundStates).not.toContain("failed");
  });
});

describe("a ticket", () => {
  it("cannot show a private note, or a name of staff, to a student", () => {
    const { messages } = examples.exampleTicket;
    const withMessage = (message: object) => ({ ...examples.exampleTicket, messages: [...messages, { ...messages[0], ...message }] });
    expect(accepts(tickets.ticketSchema, withMessage({ from: "support" }))).toBe(true);
    expect(accepts(tickets.ticketSchema, withMessage({ from: "note" }))).toBe(false);
    expect(accepts(tickets.ticketSchema, withMessage({ from: "support", byName: "Test Support" }))).toBe(false);
  });

  it("does not show a parent contact that is too new", () => {
    const view = { state: "tooNew", usableFrom: "2027-01-10T00:00:00.000Z" };
    expect(accepts(tickets.parentContactViewSchema, view)).toBe(true);
    expect(accepts(tickets.parentContactViewSchema, { ...view, phone: "+85200000000" })).toBe(false);
  });
});

describe("an email that could not be sent", () => {
  it("never says who it is for", () => {
    expect(accepts(staff.failedEmailSchema, { ...examples.exampleFailedEmail, to: "student@example.test" })).toBe(false);
  });

  it("needs a note before it is sent again", () => {
    expect(accepts(staff.retryEmailRequestSchema, { note: "The email service works again." })).toBe(true);
    expect(accepts(staff.retryEmailRequestSchema, { note: "" })).toBe(false);
  });
});
