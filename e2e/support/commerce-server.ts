import type { BrowserContext } from "@playwright/test";
import { localeQuerySchema } from "../../src/contracts/catalogue";
import {
  askRefundRequestSchema,
  cartItemRequestSchema,
  cartSchema,
  checkoutRequestSchema,
  couponRequestSchema,
  courseEnrolmentSchema,
  maximumInCart,
  notificationsResponseSchema,
  orderSchema,
  ordersQuerySchema,
  ordersResponseSchema,
  ownedCoursesResponseSchema,
  paymentPageSchema,
  readNotificationsRequestSchema,
  receiptSchema,
  sellerResponseSchema,
  type Cart,
  type CartItem,
  type CourseEnrolment,
  type Notification,
  type Order,
  type OwnedCourse,
  type Receipt,
  type Seller,
} from "../../src/contracts/commerce";
import {
  couponSchema,
  couponsQuerySchema,
  couponsResponseSchema,
  createCouponRequestSchema,
  managedOrderSchema,
  managedOrdersQuerySchema,
  managedOrdersResponseSchema,
  managedPaymentsQuerySchema,
  managedPaymentsResponseSchema,
  managedRefundSchema,
  managedRefundsQuerySchema,
  managedRefundsResponseSchema,
  refundActionRequestSchema,
  resolveOrderRequestSchema,
  saveCouponRequestSchema,
  startRefundRequestSchema,
  type Coupon,
  type ManagedOrder,
  type ManagedRefund,
} from "../../src/contracts/commerce-staff";
import { publicPageSchema, type PublicPage } from "../../src/contracts/site-content";
import type { Permission } from "../../src/contracts/permissions";
import {
  managedTicketSchema,
  managedTicketsQuerySchema,
  managedTicketsResponseSchema,
  openTicketRequestSchema,
  parentCallRequestSchema,
  parentContactViewSchema,
  staffMessageRequestSchema,
  ticketActionRequestSchema,
  ticketMessageRequestSchema,
  ticketSchema,
  ticketsResponseSchema,
  type ManagedTicket,
  type ParentContactView,
  type Ticket,
} from "../../src/contracts/tickets";
import type { Locale } from "../../src/i18n/locales";
import * as siteExamples from "../../tests/support/catalogue-examples";
import * as examples from "../../tests/support/commerce-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { PublishingServer } from "./publishing-server";
import { ok, read } from "./site-server";

type InCart = { courseId: string; list: "items" | "later"; batchId: string | null };
type InLanguage<T> = (locale: Locale) => T;

const now = "2027-01-06T02:00:00.000Z";
const { commerceIds } = examples;
const { exampleIds } = siteExamples;
const nextId = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;

/**
 * Answers the S04 requests as docs/contracts/s04-commerce.md says, with one student, one order, one refund and one ticket.
 * A test puts them in the state it is about. It proves what the pages do, and nothing about the real server.
 */
export class CommerceServer extends PublishingServer {
  /** Null while the server of S04 is not there, so that the course page uses what it read before. */
  enrolment: CourseEnrolment | null = null;
  inCart: InCart[] = [];
  hiddenCount = 0;
  /** False for the usual course: there are no live classes (record 0015). Most tests are older and choose a class. */
  hasClasses = true;
  coupon: Cart["coupon"] = null;
  isOpen = true;
  /** What a test changes about a course while it is in the cart. */
  courseChange: Partial<CartItem> = {};
  order: InLanguage<Order> | null = null;
  owned: InLanguage<OwnedCourse[]> = () => [];
  notifications: Notification[] = [];
  receipt: Receipt | null = null;
  seller: Seller | null = examples.exampleSeller;
  /** The refund policy that the order was made under. */
  refundTerms: InLanguage<PublicPage> = (locale) => ({ ...siteExamples.examplePage(locale), key: "refunds" });
  ticket: Ticket | null = null;

  managedOrder: ManagedOrder = examples.exampleManagedOrder;
  managedRefund: ManagedRefund = examples.exampleManagedRefund;
  coupons: Coupon[] = [examples.exampleCoupon];
  managedTicket: ManagedTicket = examples.exampleManagedTicket;
  parent: ParentContactView = { state: "usable", name: "Test Parent", phone: "+85200000000" };
  private made = 0;

  constructor(identity: IdentityServer) {
    super(identity);
    this.addCart();
    this.addOrders();
    this.addFinance();
    this.addCoupons();
    this.addTickets();
  }

  cart(locale: Locale): Cart {
    const item = ({ courseId, list, batchId }: InCart): CartItem => {
      const example = examples.exampleCartItem(locale);
      const course = this.courses(locale).find(({ id }) => id === courseId)!;
      const hasBatches = this.hasClasses && courseId === exampleIds.algebra;
      const batches = hasBatches ? (this.courseChange.parts?.[0] ?? example.parts[0]!).batches : [];
      const chosen = batches.find(({ id }) => id === batchId);
      const priceCents = this.courseChange.priceCents ?? course.price.amountCents;
      const problem = !hasBatches || (chosen && chosen.placesLeft > 0) ? null : chosen ? "batchFull" : "batchNeeded";
      return {
        ...example,
        courseId,
        slug: course.slug,
        title: course.title,
        type: course.type,
        artwork: course.artwork,
        priceCents,
        discountCents: list === "items" && this.coupon?.problem === null ? Math.floor(priceCents / 10) : 0,
        problems: problem ? [problem] : [],
        ...this.courseChange,
        parts: [{ courseId, title: course.title, isOwned: false, batches, chosenBatchId: hasBatches ? batchId : null }],
      };
    };
    const items = this.inCart.filter(({ list }) => list === "items").map(item);
    const sum = (of: (item: CartItem) => number) => items.reduce((total, item) => total + of(item), 0);
    const subtotalCents = sum(({ priceCents }) => priceCents);
    const discountCents = sum((item) => item.discountCents);
    const canBuy = items.length > 0 && items.every(({ problems }) => problems.length === 0);
    const shown = items.map(({ courseId, priceCents, accessDays, parts }) => [courseId.slice(-3), priceCents, accessDays, parts[0]!.chosenBatchId?.slice(-3)]);
    const order = this.order?.(locale);
    return {
      ...examples.emptyCart,
      items,
      later: this.inCart.filter(({ list }) => list === "later").map(item),
      hiddenCount: this.hiddenCount,
      coupon: this.coupon,
      subtotalCents,
      discountCents,
      totalCents: subtotalCents - discountCents,
      quote: canBuy ? `quote-${shown.flat().join("-")}-${discountCents}`.padEnd(16, "x") : null,
      checkout: { ...examples.emptyCart.checkout, isOpen: this.isOpen },
      unpaidOrderId: order?.state === "awaitingPayment" ? order.id : null,
    };
  }

  private viewer(context: BrowserContext) {
    const viewer = this.identity.readyViewer(context);
    if (!viewer) throw new Refusal("UNAUTHENTICATED");
    return viewer;
  }
  private student(context: BrowserContext) {
    if (!this.viewer(context).workspaces.includes("student")) throw new Refusal("ACTION_FORBIDDEN");
  }
  protected asStaff(context: BrowserContext, permission: Permission, { needsProof = false } = {}) {
    if (!this.viewer(context).permissions.includes(permission)) throw new Refusal("FORBIDDEN");
    const missing = needsProof && this.identity.missingProof(context);
    if (missing) throw new Refusal(missing);
  }

  private addCart() {
    this.on("GET /seller", () => ok(sellerResponseSchema, { seller: this.seller }));
    this.on("GET /courses/*/enrolment", () => {
      if (!this.enrolment) throw new Refusal("NOT_FOUND");
      return ok(courseEnrolmentSchema, this.enrolment);
    });
    const cart = (query: URLSearchParams) => ok(cartSchema, this.cart(read(localeQuerySchema, query).locale));
    this.on("GET /cart", ({ context, query }) => {
      this.student(context);
      return cart(query);
    });
    this.on("PUT /cart/items/*", ({ context, query, request, parts: [courseId] }) => {
      this.student(context);
      const { list, batches } = read(cartItemRequestSchema, request.postDataJSON());
      if (!this.courses("en").some(({ id }) => id === courseId)) throw new Refusal("NOT_FOUND");
      const offered = this.courseChange.parts?.[0]?.batches;
      if (offered && batches.some(({ batchId }) => !offered.some(({ id }) => id === batchId))) throw new Refusal("NOT_FOUND");
      const others = this.inCart.filter((item) => item.courseId !== courseId);
      if (others.filter((item) => item.list === list).length >= maximumInCart) throw new Refusal("ACTION_FORBIDDEN");
      this.inCart = [...others, { courseId: courseId!, list, batchId: batches[0]?.batchId ?? null }];
      return cart(query);
    });
    this.on("DELETE /cart/items/*", ({ context, query, parts: [courseId] }) => {
      this.student(context);
      this.inCart = this.inCart.filter((item) => item.courseId !== courseId);
      return cart(query);
    });
    this.on("PUT /cart/coupon", ({ context, query, request }) => {
      this.student(context);
      const { code } = read(couponRequestSchema, request.postDataJSON());
      this.coupon = { code, problem: code === examples.exampleCoupon.code ? null : "notValid" };
      return cart(query);
    });
    this.on("DELETE /cart/coupon", ({ context, query }) => {
      this.student(context);
      this.coupon = null;
      return cart(query);
    });
    this.on("POST /checkout", ({ context, request }) => {
      this.student(context);
      const { quote, locale } = read(checkoutRequestSchema, request.postDataJSON());
      if (!this.isOpen) throw new Refusal("FEATURE_UNAVAILABLE");
      if (quote !== this.cart(locale).quote || this.order?.(locale).payment?.state === "processing") throw new Refusal("CONFLICT");
      this.order = examples.unpaidOrder;
      return ok(paymentPageSchema, { orderId: commerceIds.order, url: examples.examplePaymentUrl }, 201);
    });
  }

  /** Changes the order in both languages. */
  changeOrder(change: Partial<Order>) {
    const before = this.order!;
    this.order = (locale) => ({ ...before(locale), ...change });
  }

  private addOrders() {
    const order = (query: URLSearchParams, id: string | undefined, status = 200) => {
      const { locale } = read(localeQuerySchema, query);
      const found = this.order?.(locale);
      if (found?.id !== id) throw new Refusal("NOT_FOUND");
      return ok(orderSchema, found!, status);
    };
    this.on("GET /orders", ({ context, query }) => {
      this.student(context);
      const found = this.order?.(read(ordersQuerySchema, query).locale);
      if (!found) return ok(ordersResponseSchema, { items: [], nextCursor: null });
      const { id, number, state, createdAt, paidAt, currency, subtotalCents, discountCents, totalCents, refundedCents, lines } = found;
      const summary = { id, number, state, createdAt, paidAt, currency, subtotalCents, discountCents, totalCents, refundedCents };
      return ok(ordersResponseSchema, { items: [{ ...summary, titles: lines.map(({ title }) => title) }], nextCursor: null });
    });
    this.on("GET /orders/*", ({ context, query, parts: [id] }) => {
      this.student(context);
      return order(query, id);
    });
    this.on("GET /orders/*/refund-terms", ({ context, query, parts: [id] }) => {
      this.student(context);
      if (this.order?.("en").id !== id) throw new Refusal("NOT_FOUND");
      return ok(publicPageSchema, this.refundTerms(read(localeQuerySchema, query).locale));
    });
    this.on("POST /orders/*/pay", ({ context }) => {
      this.student(context);
      if (!this.order?.("en").canPay) throw new Refusal("CONFLICT");
      return ok(paymentPageSchema, { orderId: commerceIds.order, url: examples.examplePaymentUrl });
    });
    this.on("POST /orders/*/cancel", ({ context, query, parts: [id] }) => {
      this.student(context);
      if (!this.order?.("en").canCancel) throw new Refusal("CONFLICT");
      this.changeOrder({ state: "cancelled", payBefore: null, canPay: false, canCancel: false });
      return order(query, id);
    });
    this.on("POST /orders/*/refunds", ({ context, query, request, parts: [id] }) => {
      this.student(context);
      const { lineIds, reason } = read(askRefundRequestSchema, request.postDataJSON());
      const before = this.order!;
      this.order = (locale) => {
        const now = before(locale);
        return {
          ...now,
          lines: now.lines.map((line) => ({ ...line, canAskRefund: false })),
          refunds: [
            { id: commerceIds.refund, state: "requested", lineIds, reason, amountCents: null, message: null, requestedAt: paidAt, endedAt: null },
          ],
        };
      };
      return order(query, id, 201);
    });
    const paidAt = examples.exampleReceipt.paidAt;
    this.on("POST /orders/*/refunds/*/withdraw", ({ context, query, parts: [id] }) => {
      this.student(context);
      const before = this.order!;
      this.order = (locale) => ({
        ...before(locale),
        lines: before(locale).lines.map((line) => ({ ...line, canAskRefund: true })),
        refunds: before(locale).refunds.map((refund) => ({ ...refund, state: "withdrawn", endedAt: paidAt })),
      });
      return order(query, id);
    });
    this.on("GET /my-courses", ({ context, query }) => {
      this.student(context);
      return ok(ownedCoursesResponseSchema, { items: this.owned(read(ordersQuerySchema, query).locale), nextCursor: null });
    });
    this.on("GET /notifications", ({ context, query }) => {
      this.viewer(context);
      read(ordersQuerySchema, query);
      const items = this.notifications;
      return ok(notificationsResponseSchema, { items, nextCursor: null, unreadCount: items.filter(({ isRead }) => !isRead).length });
    });
    this.on("POST /notifications/read", ({ context, request }) => {
      this.viewer(context);
      const { ids } = read(readNotificationsRequestSchema, request.postDataJSON());
      this.notifications = this.notifications.map((item) => (ids.includes(item.id) ? { ...item, isRead: true } : item));
      return { status: 204 };
    });
    this.on("GET /receipts/*", ({ context, parts: [id] }) => {
      const viewer = this.viewer(context);
      if (this.receipt?.id !== id || !(viewer.workspaces.includes("student") || viewer.permissions.includes("payment.view"))) {
        throw new Refusal("NOT_FOUND");
      }
      return ok(receiptSchema, this.receipt!);
    });
  }

  private addFinance() {
    const matches = (q: string | undefined, ...texts: string[]) => !q || texts.some((text) => text.toLowerCase().includes(q.toLowerCase()));
    this.on("GET /managed-orders", ({ context, query }) => {
      this.asStaff(context, "payment.view");
      const { q, state, disputed, needsReview } = read(managedOrdersQuerySchema, query);
      const { id, number, student, createdAt, paidAt, currency, totalCents, refundedCents, method, isDisputed, ...order } = this.managedOrder;
      const isFound =
        matches(q, number, student.name, student.email) &&
        (!state || state === order.state) &&
        (disputed === undefined || disputed === isDisputed) &&
        (needsReview === undefined || needsReview === order.needsReview);
      const summary = { id, number, student, createdAt, paidAt, currency, totalCents, refundedCents, method, isDisputed };
      const items = isFound ? [{ ...summary, state: order.state, needsReview: order.needsReview }] : [];
      return ok(managedOrdersResponseSchema, { items, nextCursor: null });
    });
    this.on("GET /managed-orders/*", ({ context, parts: [id] }) => {
      this.asStaff(context, "payment.view");
      if (id !== this.managedOrder.id) throw new Refusal("NOT_FOUND");
      return ok(managedOrderSchema, this.managedOrder);
    });
    this.on("POST /managed-orders/*/resolve", ({ context, request }) => {
      this.asStaff(context, "refund.approve", { needsProof: true });
      const { paymentId, decision, version } = read(resolveOrderRequestSchema, request.postDataJSON());
      const order = this.managedOrder;
      if (version !== order.version || !order.reviews.some((review) => review.paymentId === paymentId)) throw new Refusal("CONFLICT");
      this.managedOrder = {
        ...order,
        version: version + 1,
        needsReview: false,
        reviews: [],
        ...(decision === "giveAccess" && { state: "paid" as const }),
      };
      return ok(managedOrderSchema, this.managedOrder);
    });
    this.on("GET /managed-payments", ({ context, query }) => {
      this.asStaff(context, "payment.view");
      const { state, method } = read(managedPaymentsQuerySchema, query);
      const payment = examples.exampleManagedPayment;
      const isFound = (!state || state === payment.state) && (!method || method === payment.method);
      return ok(managedPaymentsResponseSchema, { items: isFound ? [payment] : [], nextCursor: null });
    });
    this.on("GET /managed-refunds", ({ context, query }) => {
      this.asStaff(context, "refund.approve");
      const asked = read(managedRefundsQuerySchema, query);
      const { id, state, order, studentName, currency, amountCents, requestedAt } = this.managedRefund;
      const items = !asked.state || asked.state === state ? [{ id, state, order, studentName, currency, amountCents, requestedAt }] : [];
      return ok(managedRefundsResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /managed-refunds", ({ context, request }) => {
      this.asStaff(context, "refund.approve", { needsProof: true });
      const { lines, message } = read(startRefundRequestSchema, request.postDataJSON());
      this.decideAmounts(lines, "awaitingSecond", message);
      this.managedRefund = { ...this.managedRefund, reason: null, details: null, actions: [] };
      return ok(managedRefundSchema, this.managedRefund, 201);
    });
    this.on("GET /managed-refunds/*", ({ context, parts: [id] }) => {
      this.asStaff(context, "refund.approve");
      if (id !== this.managedRefund.id) throw new Refusal("NOT_FOUND");
      return ok(managedRefundSchema, this.managedRefund);
    });
    this.on("POST /managed-refunds/*/actions", ({ context, request }) => {
      this.asStaff(context, "refund.approve", { needsProof: true });
      const sent = read(refundActionRequestSchema, request.postDataJSON());
      const refund = this.managedRefund;
      if (sent.version !== refund.version) throw new Refusal("CONFLICT");
      if (!refund.actions.includes(sent.action)) throw new Refusal("ACTION_FORBIDDEN");
      if (sent.action === "approve") {
        const total = sent.lines.reduce((sum, { amountCents }) => sum + amountCents, 0);
        this.decideAmounts(sent.lines, total > refund.secondApprovalAboveCents ? "awaitingSecond" : "processing", sent.message);
      } else {
        const state = sent.action === "refuse" ? "refused" : "processing";
        this.managedRefund = { ...refund, state, ...(sent.action === "refuse" && { message: sent.message }) };
      }
      const byName = this.viewer(context).displayName;
      this.managedRefund = {
        ...this.managedRefund,
        version: refund.version + 1,
        actions: [],
        history: [...refund.history, { at: now, action: sent.action, byName, note: sent.note }],
      };
      return ok(managedRefundSchema, this.managedRefund);
    });
  }

  private decideAmounts(sent: { lineId: string; amountCents: number }[], state: ManagedRefund["state"], message: string | null) {
    const lines = this.managedRefund.lines.map((line) => {
      const amountCents = sent.find(({ lineId }) => lineId === line.lineId)?.amountCents ?? null;
      if ((amountCents ?? 0) > line.leftCents) throw new Refusal("VALIDATION_FAILED", [{ path: "lines.0.amountCents", code: "OUT_OF_RANGE", min: 1, max: line.leftCents }]);
      return { ...line, amountCents };
    });
    const amountCents = sent.reduce((sum, line) => sum + line.amountCents, 0);
    this.managedRefund = { ...this.managedRefund, lines, state, message, amountCents };
  }

  private addCoupons() {
    this.on("GET /coupons", ({ context, query }) => {
      this.asStaff(context, "coupon.manage");
      const { state } = read(couponsQuerySchema, query);
      return ok(couponsResponseSchema, { items: this.coupons.filter((coupon) => !state || coupon.state === state), nextCursor: null });
    });
    this.on("POST /coupons", ({ context, request }) => {
      this.asStaff(context, "coupon.manage", { needsProof: true });
      const settings = read(createCouponRequestSchema, request.postDataJSON());
      if (this.coupons.some(({ code }) => code === settings.code)) {
        throw new Refusal("VALIDATION_FAILED", [{ path: "code", code: "ALREADY_USED" }]);
      }
      const coupon: Coupon = { ...settings, id: nextId(++this.made), version: 1, state: "active", usedCount: 0, codeFixed: false };
      this.coupons = [coupon, ...this.coupons];
      return ok(couponSchema, coupon, 201);
    });
    this.on("PUT /coupons/*", ({ context, request, parts: [id] }) => {
      this.asStaff(context, "coupon.manage", { needsProof: true });
      const { version, ...settings } = read(saveCouponRequestSchema, request.postDataJSON());
      const before = this.coupons.find((coupon) => coupon.id === id);
      if (!before) throw new Refusal("NOT_FOUND");
      if (before.version !== version) throw new Refusal("CONFLICT");
      const coupon: Coupon = { ...before, ...settings, version: version + 1, state: settings.isPaused ? "paused" : "active" };
      this.coupons = this.coupons.map((other) => (other.id === id ? coupon : other));
      return ok(couponSchema, coupon);
    });
  }

  private addTickets() {
    const own = (context: BrowserContext, id?: string) => {
      this.student(context);
      if (!this.ticket || (id && this.ticket.id !== id)) throw new Refusal("NOT_FOUND");
      return this.ticket;
    };
    this.on("GET /tickets", ({ context }) => {
      this.student(context);
      if (!this.ticket) return ok(ticketsResponseSchema, { items: [], nextCursor: null });
      const { id, number, subject, topic, state, createdAt, updatedAt } = this.ticket;
      return ok(ticketsResponseSchema, { items: [{ id, number, subject, topic, state, createdAt, updatedAt }], nextCursor: null });
    });
    this.on("POST /tickets", ({ context, request }) => {
      this.student(context);
      const { topic, subject, message, orderId } = read(openTicketRequestSchema, request.postDataJSON());
      this.ticket = {
        ...examples.exampleTicket,
        topic,
        subject,
        order: orderId ? { id: orderId, number: this.order!("en").number } : null,
        messages: [{ id: nextId(++this.made), at: now, from: "student", text: message }],
      };
      return ok(ticketSchema, this.ticket, 201);
    });
    this.on("GET /tickets/*", ({ context, parts: [id] }) => ok(ticketSchema, own(context, id)));
    this.on("POST /tickets/*/messages", ({ context, request, parts: [id] }) => {
      const ticket = own(context, id);
      const { message } = read(ticketMessageRequestSchema, request.postDataJSON());
      const messages = [...ticket.messages, { id: nextId(++this.made), at: now, from: "student" as const, text: message }];
      this.ticket = { ...ticket, state: "open", messages };
      return ok(ticketSchema, this.ticket);
    });
    this.on("POST /tickets/*/close", ({ context, parts: [id] }) => {
      this.ticket = { ...own(context, id), state: "closed" };
      return ok(ticketSchema, this.ticket);
    });

    this.on("GET /managed-tickets", ({ context, query }) => {
      this.asStaff(context, "ticket.view");
      const asked = read(managedTicketsQuerySchema, query);
      const { id, number, subject, topic, state, createdAt, updatedAt, assignee } = this.managedTicket;
      const isFound =
        (!asked.state || asked.state === state) &&
        (!asked.assigned || (asked.assigned === "me" ? assignee?.isMe === true : assignee === null));
      const items = isFound ? [{ id, number, subject, topic, state, createdAt, updatedAt, assignee }] : [];
      return ok(managedTicketsResponseSchema, { items, nextCursor: null });
    });
    this.on("GET /managed-tickets/*", ({ context, parts: [id] }) => {
      this.asStaff(context, "ticket.view");
      if (id !== this.managedTicket.id) throw new Refusal("NOT_FOUND");
      return ok(managedTicketSchema, this.managedTicket);
    });
    this.on("POST /managed-tickets/*/actions", ({ context, request }) => {
      this.asStaff(context, "ticket.reply");
      const { action, version } = read(ticketActionRequestSchema, request.postDataJSON());
      const { messages, state, version: current } = this.managedTicket;
      if (version !== current) throw new Refusal("CONFLICT");
      const base = action === "take" ? { ...examples.takenTicket, state } : examples.exampleManagedTicket;
      this.managedTicket = { ...base, messages, version: version + 1, ...(action === "close" && { state: "closed", actions: ["reopen"] }) };
      return ok(managedTicketSchema, this.managedTicket);
    });
    const taken = (context: BrowserContext) => {
      this.asStaff(context, "ticket.reply");
      if (!this.managedTicket.assignee?.isMe) throw new Refusal("ACTION_FORBIDDEN");
      return this.viewer(context).displayName;
    };
    const add = (from: "support" | "note", text: string, byName: string | null) => {
      const messages = [...this.managedTicket.messages, { id: nextId(++this.made), at: now, from, byName, text }];
      this.managedTicket = { ...this.managedTicket, messages, ...(from === "support" && { state: "answered" }) };
      return ok(managedTicketSchema, this.managedTicket);
    };
    this.on("POST /managed-tickets/*/messages", ({ context, request }) => {
      const byName = taken(context);
      const { kind, message } = read(staffMessageRequestSchema, request.postDataJSON());
      return add(kind === "reply" ? "support" : "note", message, byName);
    });
    this.on("POST /managed-tickets/*/parent-contact", ({ context }) => {
      taken(context);
      return ok(parentContactViewSchema, this.parent);
    });
    this.on("POST /managed-tickets/*/parent-calls", ({ context, request }) => {
      const byName = taken(context);
      if (this.parent.state !== "usable") throw new Refusal("ACTION_FORBIDDEN");
      return add("note", read(parentCallRequestSchema, request.postDataJSON()).summary, byName);
    });
  }
}
