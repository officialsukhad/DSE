import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { courseTypes, lineSchema } from "./catalogue";
import {
  centsSchema,
  couponCodeSchema,
  currencySchema,
  messageSchema,
  movedCentsSchema,
  orderNumberSchema,
  orderPurposes,
  orderStates,
  paidCentsSchema,
  paymentMethods,
  paymentStates,
  receiptKinds,
  refundReasons,
} from "./commerce";

/** What Finance, Marketing and Super admins see and send. The rules are in docs/contracts/s04-commerce.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const versionSchema = z.int().positive();
const staffName = text.nullable();
const title = z.strictObject({ en: text, "zh-HK": text });
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;

/** Days in Hong Kong, both included. */
const periodShape = { from: z.iso.date().optional(), to: z.iso.date().optional() };
/** An order or receipt number, the payment company's reference, or a student's name or email. */
const searchShape = { q: lineSchema(100).min(2).optional() };

// ---- Orders ----

/** `none`, or how much of a paid order was paid back. */
export const refundedAmounts = ["none", "part", "all"] as const;

/** `GET /managed-orders`, newest first. */
export const managedOrdersQuerySchema = pageQuerySchema.extend({
  ...searchShape,
  ...periodShape,
  state: z.enum(orderStates).optional(),
  refunded: z.enum(refundedAmounts).optional(),
  disputed: z.stringbool().optional(),
  /** With a payment that waits for a decision. */
  needsReview: z.stringbool().optional(),
});

export const managedOrderSummarySchema = z.strictObject({
  id,
  number: orderNumberSchema,
  state: z.enum(orderStates),
  /** `id` leads to the page of the learner. */
  student: z.strictObject({ id: id.optional(), name: text, email: z.email() }),
  createdAt: moment,
  paidAt: moment.nullable(),
  currency: currencySchema,
  totalCents: paidCentsSchema,
  refundedCents: centsSchema,
  method: z.enum(paymentMethods).nullable(),
  /** The payer has questioned the payment with their bank. The work on it comes in S13. */
  isDisputed: z.boolean(),
  /** A payment waits for a decision. The order can be `paid` all the same, by another payment. */
  needsReview: z.boolean(),
});
export type ManagedOrderSummary = z.infer<typeof managedOrderSummarySchema>;
export const managedOrdersResponseSchema = pageSchema(managedOrderSummarySchema);

export const paymentSchema = z.strictObject({
  id,
  state: z.enum(paymentStates),
  method: z.enum(paymentMethods).nullable(),
  currency: currencySchema,
  amountCents: movedCentsSchema,
  /** The payment company's. Null until it has given one. */
  reference: text.nullable(),
  createdAt: moment,
  updatedAt: moment,
});

/** Money in is positive and money out is negative. An entry is never changed. A mistake gets a second entry. */
const ledgerEntrySchema = z.strictObject({
  id,
  at: moment,
  kind: z.enum(["payment", "refund", "correction", "dispute"]),
  currency: currencySchema,
  amountCents: z.int(),
  reference: text.nullable(),
});

/** Why a payment that arrived gave no access. */
export const reviewReasons = ["placeGone", "orderEnded", "alreadyOwned", "wrongAmount", "paidTwice"] as const;
/** These payments are only ever paid back: they do not cover the order, or it is paid already. */
const onlyPaidBack: readonly string[] = ["wrongAmount", "paidTwice"];

const reviewSchema = z
  .strictObject({
    paymentId: id,
    reason: z.enum(reviewReasons),
    since: moment,
    /** For this person, now. */
    actions: z.array(z.enum(["giveAccess", "payBack"])),
  })
  .refine(({ reason, actions }) => !onlyPaidBack.includes(reason) || !actions.includes("giveAccess"), { path: ["actions"] });

export const refundStepStates = [
  "requested",
  "awaitingSecond",
  "processing",
  "refunded",
  "refused",
  "failed",
  "withdrawn",
] as const;
export type RefundStepState = (typeof refundStepStates)[number];

/** `GET /managed-orders/{id}`, and the reply to `resolve`. */
export const managedOrderSchema = managedOrderSummarySchema.extend({
  version: versionSchema,
  subtotalCents: paidCentsSchema,
  discountCents: centsSchema,
  couponCode: couponCodeSchema.nullable(),
  lines: z
    .array(
      z.strictObject({
        id,
        title,
        type: z.enum(courseTypes),
        batches: z.array(z.strictObject({ courseTitle: title, title, startsAt: moment })),
        priceCents: paidCentsSchema,
        discountCents: centsSchema,
        refundedCents: centsSchema,
      }),
    )
    .min(1),
  payments: z.array(paymentSchema),
  ledger: z.array(ledgerEntrySchema),
  /** Only what this order gave. */
  access: z.array(
    z.strictObject({
      courseId: id,
      title,
      state: z.enum(["upcoming", "active", "ended", "withdrawn"]),
      startsAt: moment,
      endsAt: moment,
    }),
  ),
  receipts: z.array(z.strictObject({ id, number: orderNumberSchema, kind: z.enum(receiptKinds), issuedAt: moment })),
  refunds: z.array(z.strictObject({ id, state: z.enum(refundStepStates), amountCents: movedCentsSchema.nullable(), requestedAt: moment })),
  /** The payments that wait for a decision. */
  reviews: z.array(reviewSchema),
  /** As in the order of the student, from S17. */
  purpose: z.enum(orderPurposes).optional(),
  places: z.int().min(2).optional(),
  /** For this person, now. */
  actions: z.array(z.enum(["startRefund"])),
});
export type ManagedOrder = z.infer<typeof managedOrderSchema>;

/** `POST /managed-orders/{id}/resolve`. Paying back starts a refund of that whole payment, and a second person has to agree. */
export const resolveOrderRequestSchema = z.strictObject({
  paymentId: id,
  decision: z.enum(["giveAccess", "payBack"]),
  version: versionSchema,
  /** For staff. It stays with the order. */
  note: messageSchema(1000),
});

// ---- Payments ----

/** `GET /managed-payments`, newest first. */
export const managedPaymentsQuerySchema = pageQuerySchema.extend({
  ...searchShape,
  ...periodShape,
  state: z.enum(paymentStates).optional(),
  method: z.enum(paymentMethods).optional(),
});
export const managedPaymentSchema = paymentSchema.extend({
  order: z.strictObject({ id, number: orderNumberSchema }),
  studentName: text,
});
export type ManagedPayment = z.infer<typeof managedPaymentSchema>;
export const managedPaymentsResponseSchema = pageSchema(managedPaymentSchema);

// ---- Refunds ----

/** `approve` is the first yes, and `confirm` the second. `retry` sends a failed one again. */
export const refundActions = ["approve", "confirm", "refuse", "retry"] as const;
export type RefundAction = (typeof refundActions)[number];

/** `GET /managed-refunds`. Those waiting for a decision come oldest first, and the rest newest first. */
export const managedRefundsQuerySchema = pageQuerySchema.extend({ ...searchShape, state: z.enum(refundStepStates).optional() });

export const managedRefundSummarySchema = z.strictObject({
  id,
  state: z.enum(refundStepStates),
  order: z.strictObject({ id, number: orderNumberSchema }),
  studentName: text,
  currency: currencySchema,
  /** Null until the first approval. */
  amountCents: movedCentsSchema.nullable(),
  requestedAt: moment,
});
export type ManagedRefundSummary = z.infer<typeof managedRefundSummarySchema>;
export const managedRefundsResponseSchema = pageSchema(managedRefundSummarySchema);

/** `GET /managed-refunds/{id}`, and the reply to every action. */
export const managedRefundSchema = managedRefundSummarySchema.extend({
  version: versionSchema,
  /** The payment that the money goes back to. */
  payment: z.strictObject({ id, reference: text.nullable(), amountCents: movedCentsSchema, paidAt: moment }),
  /** While the payment is disputed there are no `actions` except `refuse`, so that nobody is paid back twice. */
  isDisputed: z.boolean(),
  /** Null when staff started it. */
  reason: z.enum(refundReasons).nullable(),
  /** The student's own words. */
  details: text.nullable(),
  /** Empty when the whole payment goes back, because it bought nothing. That changes no access. */
  lines: z.array(
    z
      .strictObject({
        lineId: id,
        title,
        paidCents: paidCentsSchema,
        /** What can still be paid back for this course, without this refund. */
        leftCents: centsSchema,
        /** Null until the first approval. */
        amountCents: movedCentsSchema.nullable(),
      })
      .refine(({ leftCents, paidCents }) => leftCents <= paidCents, { path: ["leftCents"] }),
  ),
  /** Above this, for everything paid back on the order together, a second person has to agree. Always when staff started it. */
  secondApprovalAboveCents: centsSchema,
  /** What the student was or will be told. */
  message: text.nullable(),
  history: z.array(
    z.strictObject({
      at: moment,
      action: z.enum(["request", "start", "withdraw", "succeed", "fail", ...refundActions]),
      byName: staffName,
      note: text.nullable(),
    }),
  ),
  actions: z.array(z.enum(refundActions)),
});
export type ManagedRefund = z.infer<typeof managedRefundSchema>;

const refundLinesSchema = z
  .array(z.strictObject({ lineId: id, amountCents: movedCentsSchema }))
  .min(1)
  .max(20)
  .refine((lines) => noRepeats(lines.map(({ lineId }) => lineId)));

/** `POST /managed-refunds`. Staff start one without a student's request. It counts as the first approval, and a second person always has to agree. */
export const startRefundRequestSchema = z.strictObject({
  orderId: id,
  lines: refundLinesSchema,
  note: messageSchema(1000),
  message: messageSchema(1000).nullable(),
});

/** `POST /managed-refunds/{id}/actions`. `note` is for staff and `message` is for the student. */
export const refundActionRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("approve"),
    version: versionSchema,
    lines: refundLinesSchema,
    note: messageSchema(1000),
    message: messageSchema(1000).nullable(),
  }),
  z.strictObject({ action: z.literal("confirm"), version: versionSchema, note: messageSchema(1000) }),
  z.strictObject({ action: z.literal("refuse"), version: versionSchema, note: messageSchema(1000), message: messageSchema(1000) }),
  z.strictObject({ action: z.literal("retry"), version: versionSchema, note: messageSchema(1000) }),
]);
export type RefundActionRequest = z.infer<typeof refundActionRequestSchema>;

// ---- Coupons ----

/** The biggest discount, until the client decides. Nothing is ever free. */
export const maximumPercent = 90;

const couponSettingsSchema = z.strictObject({
  code: couponCodeSchema,
  /** For staff only. */
  name: lineSchema(100).min(1),
  discount: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("percent"), percent: z.int().min(1).max(maximumPercent) }),
    z.strictObject({ kind: z.literal("amount"), amountCents: paidCentsSchema }),
  ]),
  startsAt: moment,
  endsAt: moment,
  /** Null for no limit. */
  maximumUses: z.int().min(1).max(100_000).nullable(),
  maximumUsesEach: z.int().min(1).max(100),
  /** Null for every course. */
  courseIds: z.array(id).min(1).max(100).refine(noRepeats).nullable(),
  worksOnBundles: z.boolean(),
  isPaused: z.boolean(),
});
const endsLater = ({ startsAt, endsAt }: { startsAt: string; endsAt: string }) => Date.parse(endsAt) > Date.parse(startsAt);

/** `POST /coupons` */
export const createCouponRequestSchema = couponSettingsSchema.refine(endsLater, { path: ["endsAt"] });
export type CouponSettings = z.infer<typeof couponSettingsSchema>;

/** `PUT /coupons/{id}`. The code cannot change once it was used. Orders already made keep their price. */
export const saveCouponRequestSchema = couponSettingsSchema.extend({ version: versionSchema }).refine(endsLater, { path: ["endsAt"] });

export const couponSchema = couponSettingsSchema.extend({
  id,
  version: versionSchema,
  state: z.enum(["scheduled", "active", "paused", "ended", "usedUp"]),
  /** Paid orders, and unpaid ones that still hold a use. */
  usedCount: z.int().nonnegative(),
  codeFixed: z.boolean(),
});
export type Coupon = z.infer<typeof couponSchema>;

/** `GET /coupons`, newest first. */
export const couponsQuerySchema = pageQuerySchema.extend({ state: couponSchema.shape.state.optional() });
export const couponsResponseSchema = pageSchema(couponSchema);

// ---- Emails that could not be sent ----

/** `sendFailed` when the email service refused it or did not answer. `cutShort` when no try lived long enough to say why. */
export const failedEmailProblems = ["sendFailed", "cutShort"] as const;

/**
 * `GET /failed-emails`, newest first. An email is listed only after the server has stopped trying by itself.
 * It never says who the email is for.
 */
export const failedEmailSchema = z.strictObject({
  id,
  kind: z.enum(["orderPaid", "orderUnderReview", "refundPaid", "refundRefused", "ticketReply", "parentCall", "enrolmentOpen", "announcement", "policyChange", "dataRequestAnswered", "communityReply", "planToday", "planWeek", "courseWaiting", "giftAnswered", "subscriptionEnded", "siteAlert"]),
  createdAt: moment,
  /** When the server stopped trying. */
  failedAt: moment,
  attempts: z.int().positive(),
  problem: z.enum(failedEmailProblems),
  /** Null when it is not about an order. */
  order: z.strictObject({ id, number: orderNumberSchema }).nullable(),
});
export type FailedEmail = z.infer<typeof failedEmailSchema>;
export const failedEmailsResponseSchema = pageSchema(failedEmailSchema);

/** `POST /failed-emails/{id}/retry`. The note is kept in the audit log. */
export const retryEmailRequestSchema = z.strictObject({ note: messageSchema(1000) });
