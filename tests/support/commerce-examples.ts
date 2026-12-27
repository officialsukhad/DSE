import type { Cart, CartItem, CourseEnrolment, Notification, Order, OwnedCourse, Receipt, Seller } from "../../src/contracts/commerce";
import type { Coupon, FailedEmail, ManagedOrder, ManagedPayment, ManagedRefund } from "../../src/contracts/commerce-staff";
import type { ManagedTicket, Ticket } from "../../src/contracts/tickets";
import type { Locale } from "../../src/i18n/locales";
import { algebraDraft, contentDrafts, exampleIds } from "./catalogue-examples";

/**
 * Made-up purchases, refunds and tickets that both sides test with. They continue the courses in catalogue-examples.ts.
 * The order is the one of W01: a HK$630 course with 10% off, paid with HK$567. Tests must not change them.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const commerceIds = {
  order: uuid(601),
  line: uuid(611),
  payment: uuid(621),
  receipt: uuid(631),
  creditNote: uuid(632),
  refund: uuid(641),
  coupon: uuid(651),
  ticket: uuid(661),
  notification: uuid(671),
  failedEmail: uuid(701),
};

export const exampleQuote = "example-quote-000001";
export const examplePaymentUrl = "https://payments.example.invalid/pay/example";
const orderNumber = "DSE-EXAMPLE1";
const student = { name: "Test Student", email: "student@example.test" };
const boughtAt = "2027-01-04T02:00:00.000Z";
const paidAt = "2027-01-04T02:03:00.000Z";
const accessEnds = "2028-01-04T02:03:00.000Z";
const money = { currency: "HKD", subtotalCents: 63_000, discountCents: 6_300, totalCents: 56_700 } as const;
const title = algebraDraft.title;

export const exampleEnrolment: CourseEnrolment = {
  courseId: exampleIds.algebra,
  enrolment: "open",
  batches: [{ id: exampleIds.batch, enrolment: "open", placesLeft: 3 }],
};

const course = (locale: Locale) => ({
  slug: algebraDraft.slug!,
  title: title[locale],
  type: algebraDraft.type,
  artwork: algebraDraft.artwork,
});

/** A course that has a batch, which the student has chosen. */
export const exampleCartItem = (locale: Locale): CartItem => ({
  courseId: exampleIds.algebra,
  ...course(locale),
  accessDays: 365,
  priceCents: 63_000,
  discountCents: 0,
  separateCents: null,
  parts: [
    {
      courseId: exampleIds.algebra,
      title: title[locale],
      isOwned: false,
      batches: [
        {
          id: exampleIds.batch,
          title: contentDrafts.batches.title[locale],
          timetable: contentDrafts.batches.timetable[locale],
          startsAt: contentDrafts.batches.startsAt!,
          enrolmentClosesAt: contentDrafts.batches.enrolmentClosesAt!,
          placesLeft: 3,
        },
      ],
      chosenBatchId: exampleIds.batch,
    },
  ],
  problems: [],
});

export const emptyCart: Cart = {
  items: [],
  later: [],
  hiddenCount: 0,
  coupon: null,
  currency: "HKD",
  subtotalCents: 0,
  discountCents: 0,
  totalCents: 0,
  quote: null,
  checkout: { isOpen: true, methods: ["fps", "alipayHk", "visa", "mastercard"] },
  unpaidOrderId: null,
};

/** The cart of W01, with its coupon. */
export const exampleCart = (locale: Locale): Cart => ({
  ...emptyCart,
  items: [{ ...exampleCartItem(locale), discountCents: 6_300 }],
  coupon: { code: "EXAMPLE10", problem: null },
  ...money,
  quote: exampleQuote,
});

const batch = (locale: Locale) => ({
  title: contentDrafts.batches.title[locale],
  timetable: contentDrafts.batches.timetable[locale],
  startsAt: contentDrafts.batches.startsAt!,
});

/** Just made, and not paid yet. */
export const unpaidOrder = (locale: Locale): Order => ({
  id: commerceIds.order,
  number: orderNumber,
  state: "awaitingPayment",
  createdAt: boughtAt,
  paidAt: null,
  ...money,
  refundedCents: 0,
  lines: [
    {
      id: commerceIds.line,
      ...course(locale),
      accessDays: 365,
      batches: [{ courseTitle: title[locale], ...batch(locale) }],
      priceCents: 63_000,
      discountCents: 6_300,
      refundedCents: 0,
      canAskRefund: false,
    },
  ],
  couponCode: "EXAMPLE10",
  payBefore: "2027-01-04T02:30:00.000Z",
  payment: { state: "pending", method: null },
  canPay: true,
  canCancel: true,
  receipts: [],
  refunds: [],
});

export const paidOrder = (locale: Locale): Order => {
  const order = unpaidOrder(locale);
  return {
    ...order,
    state: "paid",
    paidAt,
    lines: order.lines.map((line) => ({ ...line, canAskRefund: true })),
    payBefore: null,
    payment: { state: "paid", method: "fps" },
    canPay: false,
    canCancel: false,
    receipts: [{ id: commerceIds.receipt, number: "R-EXAMPLE1", kind: "receipt", issuedAt: paidAt }],
  };
};

export const exampleSeller: Seller = {
  name: { en: "Example Education (made up)", "zh-HK": "示例教育（虛構）" },
  address: { en: "1 Example Road, Hong Kong", "zh-HK": "香港示例道1號" },
  registrationNumber: null,
};

export const exampleReceipt: Receipt = {
  id: commerceIds.receipt,
  number: "R-EXAMPLE1",
  kind: "receipt",
  issuedAt: paidAt,
  orderNumber,
  receiptNumber: null,
  issuer: exampleSeller,
  student,
  lines: [{ title, priceCents: 63_000, discountCents: 6_300 }],
  ...money,
  paidAt,
  method: "fps",
  reference: "example-payment-1",
};

export const exampleOwnedCourse = (locale: Locale): OwnedCourse => ({
  courseId: exampleIds.algebra,
  ...course(locale),
  state: "active",
  startsAt: paidAt,
  endsAt: accessEnds,
  batch: batch(locale),
});

export const exampleNotification: Notification = {
  id: commerceIds.notification,
  at: paidAt,
  isRead: false,
  notice: { kind: "orderPaid", orderId: commerceIds.order, orderNumber },
};

export const exampleManagedOrder: ManagedOrder = {
  id: commerceIds.order,
  number: orderNumber,
  state: "paid",
  student,
  createdAt: boughtAt,
  paidAt,
  ...money,
  refundedCents: 0,
  method: "fps",
  isDisputed: false,
  needsReview: false,
  version: 2,
  couponCode: "EXAMPLE10",
  lines: [
    {
      id: commerceIds.line,
      title,
      type: algebraDraft.type,
      batches: [{ courseTitle: title, title: contentDrafts.batches.title, startsAt: contentDrafts.batches.startsAt! }],
      priceCents: 63_000,
      discountCents: 6_300,
      refundedCents: 0,
    },
  ],
  payments: [
    {
      id: commerceIds.payment,
      state: "paid",
      method: "fps",
      currency: "HKD",
      amountCents: 56_700,
      reference: "example-payment-1",
      createdAt: boughtAt,
      updatedAt: paidAt,
    },
  ],
  ledger: [
    { id: uuid(681), at: paidAt, kind: "payment", currency: "HKD", amountCents: 56_700, reference: "example-payment-1" },
  ],
  access: [{ courseId: exampleIds.algebra, title, state: "active", startsAt: paidAt, endsAt: accessEnds }],
  receipts: [{ id: commerceIds.receipt, number: "R-EXAMPLE1", kind: "receipt", issuedAt: paidAt }],
  refunds: [],
  reviews: [],
  actions: ["startRefund"],
};

export const exampleManagedPayment: ManagedPayment = {
  ...exampleManagedOrder.payments[0]!,
  order: { id: commerceIds.order, number: orderNumber },
  studentName: student.name,
};

/** Asked for by the student, and nobody has decided yet. */
export const exampleManagedRefund: ManagedRefund = {
  id: commerceIds.refund,
  state: "requested",
  order: { id: commerceIds.order, number: orderNumber },
  studentName: student.name,
  currency: "HKD",
  amountCents: null,
  requestedAt: "2027-01-05T03:00:00.000Z",
  version: 1,
  payment: { id: commerceIds.payment, reference: "example-payment-1", amountCents: 56_700, paidAt },
  isDisputed: false,
  reason: "timetable",
  details: "The class is at the same time as my school lesson.",
  lines: [{ lineId: commerceIds.line, title, paidCents: 56_700, leftCents: 56_700, amountCents: null }],
  secondApprovalAboveCents: 100_000,
  message: null,
  history: [{ at: "2027-01-05T03:00:00.000Z", action: "request", byName: student.name, note: null }],
  actions: ["approve", "refuse"],
};

export const exampleCoupon: Coupon = {
  id: commerceIds.coupon,
  version: 1,
  state: "active",
  usedCount: 1,
  codeFixed: true,
  code: "EXAMPLE10",
  name: "Made-up coupon for tests",
  discount: { kind: "percent", percent: 10 },
  startsAt: "2026-12-31T16:00:00.000Z",
  endsAt: "2027-01-31T16:00:00.000Z",
  maximumUses: 100,
  maximumUsesEach: 1,
  courseIds: null,
  worksOnBundles: true,
  isPaused: false,
};

/** Its receipt and notification arrived all the same. */
export const exampleFailedEmail: FailedEmail = {
  id: commerceIds.failedEmail,
  kind: "orderPaid",
  createdAt: paidAt,
  failedAt: "2027-01-04T04:40:00.000Z",
  attempts: 5,
  problem: "sendFailed",
  order: { id: commerceIds.order, number: orderNumber },
};

const ticketShape = {
  id: commerceIds.ticket,
  number: "T-EXAMPLE1",
  subject: "I cannot find my course",
  topic: "access",
  state: "open",
  createdAt: "2027-01-06T01:00:00.000Z",
  updatedAt: "2027-01-06T01:00:00.000Z",
} as const;
const firstMessage = { id: uuid(691), at: "2027-01-06T01:00:00.000Z", from: "student", text: "Where does it appear?" } as const;

export const exampleTicket: Ticket = {
  ...ticketShape,
  order: { id: commerceIds.order, number: orderNumber },
  messages: [firstMessage],
  feedback: null,
};

/** As someone sees it who has not taken it. */
export const exampleManagedTicket: ManagedTicket = {
  ...ticketShape,
  assignee: null,
  version: 1,
  messages: [{ ...firstMessage, byName: null }],
  context: null,
  canReply: false,
  actions: ["take"],
};

/** As the person sees it who has taken it. */
export const takenTicket: ManagedTicket = {
  ...exampleManagedTicket,
  assignee: { name: "Test Support", isMe: true },
  version: 2,
  context: {
    student,
    order: {
      number: orderNumber,
      state: "paid",
      createdAt: boughtAt,
      titles: [title],
      currency: "HKD",
      totalCents: 56_700,
      refundedCents: 0,
    },
    access: [{ title, state: "active", startsAt: paidAt, endsAt: accessEnds }],
  },
  canReply: true,
  actions: ["release", "close"],
};
