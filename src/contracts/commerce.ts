import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { artworks, courseTypes, enrolmentStates, lineSchema, localeQuerySchema, slugSchema } from "./catalogue";

/**
 * What a student sees and sends while buying: the cart, orders, receipts, refunds and the courses they own.
 * The rules are in docs/contracts/s04-commerce.md. No request here ever carries a price or a total.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;
const sum = (amounts: readonly number[]) => amounts.reduce((total, amount) => total + amount, 0);

/** Whole cents. A price is never zero, but a discount or a refund can be. */
export const centsSchema = z.int().min(0).max(2_000_000_00);
export const paidCentsSchema = centsSchema.min(100);
/** Money that moved, or will. It can be less than any price, such as the last cents left to pay back. */
export const movedCentsSchema = centsSchema.min(1);
/** The only currency. It is in every reply that has an amount, so that nobody has to assume it. */
export const currencySchema = z.literal("HKD");

/** Text that a person writes. The only control character it may hold is a line break. */
export const messageSchema = (max: number) =>
  z.string().normalize("NFC").trim().min(1).max(max).regex(/^(?:[^\p{Cc}\p{Cs}]|\n)*$/u);

/** The nine in the brief, and American Express, which the client added. One is offered only after it has been tested with the payment company. */
export const paymentMethods = [
  "alipayHk",
  "fps",
  "wechatPayHk",
  "payMe",
  "visa",
  "mastercard",
  "americanExpress",
  "applePay",
  "googlePay",
  "alipay",
] as const;
export type PaymentMethod = (typeof paymentMethods)[number];

/** What people read out and search for, such as `DSE-7K2M9Q4T`. It says nothing about how many orders there are. */
export const orderNumberSchema = z.string().regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/).min(6).max(30);

const totalsShape = { currency: currencySchema, subtotalCents: centsSchema, discountCents: centsSchema, totalCents: centsSchema };
const addsUp = ({ subtotalCents, discountCents, totalCents }: { subtotalCents: number; discountCents: number; totalCents: number }) =>
  totalCents === subtotalCents - discountCents;

// ---- Places ----

/** `GET /courses/{slug}/enrolment`. Never cached, so that places left are true. The cart and the checkout check again. */
export const courseEnrolmentSchema = z.strictObject({
  courseId: id,
  enrolment: z.enum(enrolmentStates),
  batches: z.array(z.strictObject({ id, enrolment: z.enum(enrolmentStates), placesLeft: z.int().nonnegative() })),
});
export type CourseEnrolment = z.infer<typeof courseEnrolmentSchema>;

// ---- Cart ----

export const maximumInCart = 20;
export const maximumForLater = 50;

export const couponCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/)
  .min(4)
  .max(30);

/** A batch that can still be joined, or that is only full. */
const batchChoiceSchema = z.strictObject({
  id,
  title: text,
  timetable: text,
  startsAt: moment,
  enrolmentClosesAt: moment,
  placesLeft: z.int().nonnegative(),
});

/** One course that the student would get. An ordinary course has one part, itself. A bundle has one for each course. */
const cartPartSchema = z.strictObject({
  courseId: id,
  title: text,
  /** They have access to it now, or will when a batch they bought starts. */
  isOwned: z.boolean(),
  /** Empty for a course without batches. Otherwise one has to be chosen. */
  batches: z.array(batchChoiceSchema),
  chosenBatchId: id.nullable(),
});

/** Why something in the cart cannot be bought now. */
export const cartProblems = ["batchNeeded", "batchFull", "batchClosed", "notOpen", "alreadyOwned"] as const;
export type CartProblem = (typeof cartProblems)[number];

export const cartItemSchema = z.strictObject({
  courseId: id,
  slug: slugSchema,
  title: text,
  type: z.enum(courseTypes),
  artwork: z.enum(artworks),
  accessDays: z.int().positive(),
  priceCents: paidCentsSchema,
  /** This course's share of the coupon. Always 0 for something saved for later. */
  discountCents: centsSchema,
  /** For a bundle: what its courses cost one by one. Null for anything else. */
  separateCents: paidCentsSchema.nullable(),
  parts: z.array(cartPartSchema).min(1),
  problems: z.array(z.enum(cartProblems)).refine(noRepeats),
});
export type CartItem = z.infer<typeof cartItemSchema>;

/**
 * `notValid` covers a code that never existed, has not started, has ended, is paused or is used up.
 * They look the same, so that nobody can find codes by guessing.
 */
export const couponProblems = ["notValid", "alreadyUsed", "notForTheseCourses"] as const;

/** `GET /cart`, and the reply to every change of it. */
export const cartSchema = z
  .strictObject({
    items: z.array(cartItemSchema).max(maximumInCart),
    /** Kept, and not part of the total. */
    later: z.array(cartItemSchema).max(maximumForLater),
    /** How many courses in the two lists are not public now, and so are left out. */
    hiddenCount: z.int().nonnegative(),
    coupon: z.strictObject({ code: couponCodeSchema, problem: z.enum(couponProblems).nullable() }).nullable(),
    ...totalsShape,
    /**
     * Stands for exactly what is shown: courses, batches, prices, access, coupon and refund terms. Only the server can read it.
     * Null when nothing can be bought, because the cart is empty or something in it has a problem.
     */
    quote: z.string().min(16).max(200).nullable(),
    checkout: z.strictObject({ isOpen: z.boolean(), methods: z.array(z.enum(paymentMethods)).refine(noRepeats) }),
    /** An earlier order that still waits for its payment. */
    unpaidOrderId: id.nullable(),
  })
  .refine(addsUp, { path: ["totalCents"] })
  .refine(({ items, subtotalCents }) => subtotalCents === sum(items.map((item) => item.priceCents)), { path: ["subtotalCents"] })
  .refine(({ items, discountCents }) => discountCents === sum(items.map((item) => item.discountCents)), { path: ["discountCents"] })
  .refine(({ items, quote }) => quote === null || (items.length > 0 && items.every(({ problems }) => problems.length === 0)), {
    path: ["quote"],
  });
export type Cart = z.infer<typeof cartSchema>;

/** `PUT /cart/items/{courseId}?locale=`. Adds the course, moves it between the lists, or changes its batches. */
export const cartItemRequestSchema = z.strictObject({
  list: z.enum(["items", "later"]),
  /** For a bundle, one for each course that has batches. Leaving one out is allowed until the checkout. */
  batches: z
    .array(z.strictObject({ courseId: id, batchId: id }))
    .max(20)
    .refine((batches) => noRepeats(batches.map(({ courseId }) => courseId))),
});

/** `PUT /cart/coupon?locale=`. The reply is the cart, whose `coupon` says if the code works. */
export const couponRequestSchema = z.strictObject({ code: couponCodeSchema });

// ---- Checkout ----

/** `POST /checkout`. A `quote` that is no longer true is a `CONFLICT`: read the cart again and show what changed. */
export const checkoutRequestSchema = z.strictObject({
  quote: z.string().min(16).max(200),
  /** The language of the payment page, and of the messages about this order. */
  locale: localeQuerySchema.shape.locale,
});

/** The payment company's own page. Card details are typed there and never here. */
export const paymentPageSchema = z.strictObject({ orderId: id, url: z.url({ protocol: /^https$/ }).max(2000) });

// ---- Orders ----

export const orderStates = ["awaitingPayment", "paid", "underReview", "expired", "cancelled"] as const;
export type OrderState = (typeof orderStates)[number];

/** One try at paying. An order can have several, and at most one ends as `paid`. */
export const paymentStates = ["pending", "processing", "paid", "failed", "cancelled", "expired"] as const;
export type PaymentState = (typeof paymentStates)[number];

/** What a student sees of a refund. While it waits for a second approver it is still `requested`. */
export const refundStates = ["requested", "processing", "refunded", "refused", "withdrawn"] as const;
export type RefundState = (typeof refundStates)[number];

export const refundReasons = ["changedMind", "wrongCourse", "timetable", "technical", "duplicate", "notGiven", "notAsDescribed", "other"] as const;
export type RefundReason = (typeof refundReasons)[number];
/** Something went wrong on our side. The limits for a change of mind do not decide these. */
export const ourFaultReasons: readonly RefundReason[] = ["duplicate", "notGiven", "notAsDescribed"];

const orderBatchSchema = z.strictObject({ courseTitle: text, title: text, timetable: text, startsAt: moment });

const orderLineSchema = z
  .strictObject({
    id,
    /** Null once the course is no longer public. */
    slug: slugSchema.nullable(),
    title: text,
    type: z.enum(courseTypes),
    artwork: z.enum(artworks),
    accessDays: z.int().positive(),
    batches: z.array(orderBatchSchema),
    priceCents: paidCentsSchema,
    discountCents: centsSchema,
    refundedCents: centsSchema,
    /** Worked out by the server from the access and what was already asked for. */
    canAskRefund: z.boolean(),
  })
  .refine(({ priceCents, discountCents, refundedCents }) => refundedCents <= priceCents - discountCents, { path: ["refundedCents"] });

const refundSchema = z
  .strictObject({
    id,
    state: z.enum(refundStates),
    /** Empty when a payment is returned whole that bought nothing, such as a second one for the same order. */
    lineIds: z.array(id).refine(noRepeats),
    /** Null when staff started it. It appears once a second person has agreed. */
    reason: z.enum(refundReasons).nullable(),
    /** What is or will be paid back. Null while it is `requested`, also when a first person has agreed. */
    amountCents: movedCentsSchema.nullable(),
    /** Written for the student, such as why it was refused. Null while it is `requested`. */
    message: text.nullable(),
    requestedAt: moment,
    /** When it was refunded, refused or withdrawn. */
    endedAt: moment.nullable(),
  })
  .refine(({ state, reason, amountCents, message }) => state !== "requested" || (reason !== null && amountCents === null && message === null), {
    path: ["amountCents"],
  });

export const receiptKinds = ["receipt", "creditNote"] as const;
const receiptNameSchema = z.strictObject({ id, number: orderNumberSchema, kind: z.enum(receiptKinds), issuedAt: moment });

const orderBase = {
  id,
  number: orderNumberSchema,
  state: z.enum(orderStates),
  createdAt: moment,
  paidAt: moment.nullable(),
  ...totalsShape,
  refundedCents: centsSchema,
};

/** `GET /orders?locale=`, newest first. */
export const orderSummarySchema = z
  .strictObject({ ...orderBase, titles: z.array(text).min(1) })
  .refine(addsUp, { path: ["totalCents"] });
export type OrderSummary = z.infer<typeof orderSummarySchema>;
export const ordersQuerySchema = pageQuerySchema.extend(localeQuerySchema.shape);
export const ordersResponseSchema = pageSchema(orderSummarySchema);

export const orderPurposes = ["own", "gift", "group"] as const;
/** `GET /orders/{id}?locale=`, and the reply to every request about one order. The titles are those at the time of buying. */
export const orderSchema = z
  .strictObject({
    ...orderBase,
    lines: z.array(orderLineSchema).min(1),
    couponCode: couponCodeSchema.nullable(),
    /** When the places are released. A new try at paying never moves it. Null unless it is waiting for payment. */
    payBefore: moment.nullable(),
    /** The newest try at paying. */
    payment: z.strictObject({ state: z.enum(paymentStates), method: z.enum(paymentMethods).nullable() }).nullable(),
    /** For whom it is, from S17. Left out for the student who ordered. A gift and places give that student no access. */
    purpose: z.enum(orderPurposes).optional(),
    /** How many places a group bought. The price of its line is for all of them. */
    places: z.int().min(2).optional(),
    /** False too when little time is left, because the payment page has to close before `payBefore`. */
    canPay: z.boolean(),
    canCancel: z.boolean(),
    receipts: z.array(receiptNameSchema),
    refunds: z.array(refundSchema),
  })
  .refine(addsUp, { path: ["totalCents"] })
  .refine(({ lines, subtotalCents }) => subtotalCents === sum(lines.map((line) => line.priceCents)), { path: ["subtotalCents"] })
  .refine(({ lines, discountCents }) => discountCents === sum(lines.map((line) => line.discountCents)), { path: ["discountCents"] })
  .refine(({ lines, refundedCents }) => refundedCents === sum(lines.map((line) => line.refundedCents)), { path: ["refundedCents"] })
  .refine(({ state, payBefore }) => (state === "awaitingPayment") === (payBefore !== null), { path: ["payBefore"] });
export type Order = z.infer<typeof orderSchema>;

/** `POST /orders/{id}/refunds`. Whole courses only. Finance decides the amount. */
export const askRefundRequestSchema = z.strictObject({
  lineIds: z.array(id).min(1).max(maximumInCart).refine(noRepeats),
  reason: z.enum(refundReasons),
  details: messageSchema(2000).nullable(),
});

// ---- The seller ----

const bothLanguages = z.strictObject({ en: text, "zh-HK": text });

/** Who sells the courses: the legal name, and the usual place of business, which is never a post office box. */
export const sellerSchema = z.strictObject({ name: bothLanguages, address: bothLanguages, registrationNumber: text.nullable() });
export type Seller = z.infer<typeof sellerSchema>;

/** `GET /seller`. Null in production until the client's details are set. Nothing can be bought then. */
export const sellerResponseSchema = z.strictObject({ seller: sellerSchema.nullable() });

// ---- Receipts ----

/** `GET /receipts/{id}`. It shows both languages at once. Nothing in it changes after it is issued. A credit note has the amounts paid back, as positive numbers. */
export const receiptSchema = z
  .strictObject({
    ...receiptNameSchema.shape,
    orderNumber: orderNumberSchema,
    /** For a credit note, the receipt it corrects. */
    receiptNumber: orderNumberSchema.nullable(),
    /** The seller, as it was when this was issued. */
    issuer: sellerSchema,
    /** The student's, whoever paid. */
    student: z.strictObject({ name: text, email: z.email() }),
    lines: z.array(z.strictObject({ title: bothLanguages, priceCents: movedCentsSchema, discountCents: centsSchema })).min(1),
    ...totalsShape,
    paidAt: moment,
    method: z.enum(paymentMethods).nullable(),
    /** The payment company's own reference. */
    reference: text,
  })
  .refine(addsUp, { path: ["totalCents"] })
  .refine(({ kind, receiptNumber }) => (kind === "creditNote") === (receiptNumber !== null), { path: ["receiptNumber"] })
  .refine(({ lines, subtotalCents }) => subtotalCents === sum(lines.map((line) => line.priceCents)), { path: ["subtotalCents"] })
  .refine(({ lines, discountCents }) => discountCents === sum(lines.map((line) => line.discountCents)), { path: ["discountCents"] });
export type Receipt = z.infer<typeof receiptSchema>;

// ---- My Courses ----

/** One row for each course, however many purchases include it. `upcoming` waits for the start of its batch. */
export const ownedCourseSchema = z.strictObject({
  courseId: id,
  slug: slugSchema.nullable(),
  title: text,
  type: z.enum(courseTypes),
  artwork: z.enum(artworks),
  state: z.enum(["upcoming", "active", "ended"]),
  startsAt: moment,
  endsAt: moment,
  batch: orderBatchSchema.omit({ courseTitle: true }).nullable(),
});
export type OwnedCourse = z.infer<typeof ownedCourseSchema>;

/** `GET /my-courses?locale=`. Active first, then upcoming, then ended. */
export const ownedCoursesResponseSchema = pageSchema(ownedCourseSchema);

// ---- Notifications ----

const orderName = { orderId: id, orderNumber: orderNumberSchema };

/** What happened. The page has the wording, so it always reads in the language of the page. */
const noticeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["orderPaid", "orderUnderReview", "orderExpired", "refundPaid", "refundRefused"]), ...orderName }),
  z.strictObject({ kind: z.literal("ticketReply"), ticketId: id, ticketNumber: orderNumberSchema }),
  z.strictObject({ kind: z.literal("enrolmentOpen"), slug: slugSchema, title: lineSchema(150).min(1) }),
  /** From S05 to S07. Each title is in the language that was asked for. The last four need staff help. */
  z.strictObject({ kind: z.literal("documentUpdated"), documentId: id, title: text }),
  z.strictObject({ kind: z.literal("resultCorrected"), attemptId: id, title: text }),
  z.strictObject({ kind: z.literal("resultReady"), attemptId: id, title: text }),
  z.strictObject({ kind: z.literal("doubtReply"), doubtId: id, title: text }),
  z.strictObject({ kind: z.literal("reportReady"), reportId: id, title: text }),
  z.strictObject({ kind: z.literal("rewriteAsked"), taskId: id, title: text }),
  /** From S08 to S13. A title is never one of someone else's words: for a thread it is only its title. */
  z.strictObject({ kind: z.enum(["planToday", "planWeek"]), day: z.iso.date() }),
  z.strictObject({ kind: z.literal("certificateReady"), certificateId: id, title: text }),
  z.strictObject({ kind: z.literal("threadReply"), threadId: id, title: text }),
  z.strictObject({ kind: z.literal("postDecided"), decisionId: id }),
  z.strictObject({ kind: z.literal("announcement"), announcementId: id, title: text }),
  z.strictObject({ kind: z.literal("policyChange"), policy: z.enum(["terms", "privacy", "refunds", "community"]), startsOn: z.iso.date() }),
  z.strictObject({ kind: z.literal("dataRequestAnswered"), requestId: id }),
  z.strictObject({ kind: z.literal("feedbackAnswered"), feedbackId: id }),
  /** Staff gave, extended or ended access to a course. Moving it ends it for one person and gives it to the other. */
  z.strictObject({ kind: z.literal("accessChanged"), change: z.enum(["given", "extended", "ended"]), title: text }),
  /** From S14 to S17. A course waits for this person's answer in My Courses. It names no course and no giver. */
  z.strictObject({ kind: z.literal("courseWaiting"), from: z.enum(["former", "gift", "group", "school"]) }),
  /** For the giver, so that they know when the money can go back. */
  z.strictObject({ kind: z.literal("giftAnswered"), answer: z.enum(["accepted", "declined", "expired"]), title: text }),
  /** Sales were paused for so long that it could not renew. Nothing was charged, and the student can subscribe again once sales are open. */
  z.strictObject({ kind: z.literal("subscriptionEnded"), reason: z.enum(["paused"]), title: text }),
]);

export const notificationSchema = z.strictObject({ id, at: moment, isRead: z.boolean(), notice: noticeSchema });
export type Notification = z.infer<typeof notificationSchema>;

/** `GET /notifications?locale=`, newest first. */
export const notificationsResponseSchema = pageSchema(notificationSchema).extend({ unreadCount: z.int().nonnegative() });

/** `POST /notifications/read` */
export const readNotificationsRequestSchema = z.strictObject({ ids: z.array(id).min(1).max(100).refine(noRepeats) });
