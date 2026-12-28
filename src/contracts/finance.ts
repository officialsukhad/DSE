import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema } from "./catalogue";
import { currencySchema, messageSchema, orderNumberSchema, paidCentsSchema, paymentMethods } from "./commerce";
import { daySchema } from "./learning";
import { titleSchema, versionSchema } from "./materials";

/**
 * Settlement, disputes, tutor earnings, reports, subscriptions and referrals of S13. Whole cents.
 * Everything is worked out from the ledger of S04, which nothing here changes by hand. The rules are in docs/contracts/s08-s13-operations.md.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
/** Can be below zero, such as a month with more refunds than sales. */
const balanceSchema = z.int().min(-1_000_000_000_00).max(1_000_000_000_00);
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
/** Hundredths of a percent, so 12.5% is 1250. */
const basisPointsSchema = z.int().min(0).max(10_000);

// ---- Settlement ----

export const settlementStates = ["checking", "matched", "differs", "accepted"] as const;
export const settlementProblems = ["notInLedger", "notInStatement", "amountDiffers", "repeated"] as const;
/** `GET /settlements`, `GET /settlements/{id}`. One statement of the payment company, set against our ledger. */
export const settlementSchema = z.strictObject({
  id,
  version: versionSchema,
  reference: text,
  from: daySchema,
  to: daySchema,
  currency: currencySchema,
  state: z.enum(settlementStates),
  lines: count,
  paidCents: balanceSchema,
  refundedCents: balanceSchema,
  feeCents: balanceSchema,
  payoutCents: balanceSchema,
  ledgerCents: balanceSchema,
  differenceCents: balanceSchema,
  receivedAt: moment,
  acceptedBy: text.nullable(),
  canAccept: z.boolean(),
});
export type Settlement = z.infer<typeof settlementSchema>;
export const settlementsResponseSchema = pageSchema(settlementSchema);
/** `GET /settlements/{id}/problems` */
export const settlementProblemSchema = z.strictObject({
  id,
  why: z.enum(settlementProblems),
  payment: z.string().nullable(),
  order: z.strictObject({ id, number: orderNumberSchema }).nullable(),
  statementCents: balanceSchema.nullable(),
  ledgerCents: balanceSchema.nullable(),
  /** Set when someone explained it. A difference is never made to disappear. */
  explanation: z.string().nullable(),
});
export type SettlementProblem = z.infer<typeof settlementProblemSchema>;
export const settlementProblemsResponseSchema = pageSchema(settlementProblemSchema);
/** `POST /settlements`, a file with purpose `settlementStatement` and `settlementColumns` as its first row. The same file twice is the first settlement. */
export const settlementColumns = ["payment_id", "kind", "amount_cents", "fee_cents", "currency", "paid_on"] as const;
export const addSettlementRequestSchema = z.strictObject({ fileId: id, reference: lineSchema(100).min(1), payoutCents: balanceSchema });
/** `PUT /settlements/{id}/problems/{problemId}` */
export const explainProblemRequestSchema = z.strictObject({ explanation: messageSchema(1000) });
/** `POST /settlements/{id}/accept`. Only when every problem has an explanation. Needs `requireProof`. */
export const acceptSettlementRequestSchema = z.strictObject({ version: versionSchema, note: messageSchema(1000).nullable() });

// ---- Disputes ----

export const disputeStates = ["open", "evidenceSent", "won", "lost"] as const;
/** `GET /disputes`, `GET /disputes/{id}`. The payment company opens and decides them. Losing one ends the access and writes to the ledger. */
export const disputeSchema = z.strictObject({
  id,
  version: versionSchema,
  order: z.strictObject({ id, number: orderNumberSchema }),
  method: z.enum(paymentMethods),
  amountCents: paidCentsSchema,
  state: z.enum(disputeStates),
  /** The company's words. Null when it gave none. */
  reason: text.nullable(),
  openedAt: moment,
  answerBy: moment.nullable(),
  /** What we know: when it was bought, when access began, and how much was used. No learning content. */
  facts: z.array(z.strictObject({ kind: z.enum(["orderedAt", "paidAt", "accessFrom", "lessonsOpened", "watchedPercent", "refundedCents"]), value: text })),
  notes: z.array(z.strictObject({ at: moment, byName: text, text })).max(100),
  canSendEvidence: z.boolean(),
  /** Words that were sent while the company did not answer. Until it does, only the same words can be sent again. */
  triedWords: text.optional(),
});
export type Dispute = z.infer<typeof disputeSchema>;
export const disputesQuerySchema = pageQuerySchema.extend({ state: z.enum(disputeStates).optional() });
export const disputesResponseSchema = pageSchema(disputeSchema);
/** `POST /disputes/{id}/notes` */
export const disputeNoteRequestSchema = z.strictObject({ text: messageSchema(2000) });
/** `POST /disputes/{id}/evidence`. Sends the facts and these words to the company, once. Needs `requireProof`. */
export const disputeEvidenceRequestSchema = z.strictObject({ version: versionSchema, words: messageSchema(4000) });

// ---- What tutors earn ----

/**
 * `GET` and `POST /compensation-rules`. None exists until the client has decided them, and then nothing is worked out.
 * A rule is never changed. A new one starts on a later day.
 */
export const compensationRuleSchema = z.strictObject({
  id,
  tutorId: id,
  tutorName: text,
  /** Null is every course of the tutor. One for a course goes before it. */
  course: z.strictObject({ id, title: titleSchema }).nullable(),
  /** A share of what was paid, after discounts and refunds. */
  shareBasisPoints: basisPointsSchema,
  feesTakenOffFirst: z.boolean(),
  startsOn: daySchema,
  addedByName: text,
});
export type CompensationRule = z.infer<typeof compensationRuleSchema>;
export const compensationRulesResponseSchema = pageSchema(compensationRuleSchema);
export const addCompensationRuleRequestSchema = z.strictObject({ tutorId: id, courseId: id.nullable(), shareBasisPoints: basisPointsSchema, feesTakenOffFirst: z.boolean(), startsOn: daySchema, reason: lineSchema(500).min(1) });

export const earningStates = ["working", "approved", "paid"] as const;
/** `refundsCents` also has lost disputes. `GET /earnings?month=` for Finance, and `GET /my-earnings` for a tutor, who sees only their own. A refund later is a line in a later month. */
export const earningSchema = z.strictObject({
  id,
  version: versionSchema,
  tutor: z.strictObject({ id, name: text }),
  month: monthSchema,
  state: z.enum(earningStates),
  currency: currencySchema,
  salesCents: balanceSchema,
  refundsCents: balanceSchema,
  feesCents: balanceSchema,
  /** False while a fee that the rule takes off first is in no accepted statement yet. `earnedCents` can then change, and the month cannot be approved. */
  feesKnown: z.boolean(),
  earnedCents: balanceSchema,
  lines: z.array(z.strictObject({ course: z.strictObject({ id, title: titleSchema }), sold: count, refunded: count, salesCents: balanceSchema, refundsCents: balanceSchema, shareBasisPoints: basisPointsSchema, earnedCents: balanceSchema })).max(200),
  approvedAt: moment.nullable(),
  /** That money was sent outside this site. We send none. */
  paidOn: daySchema.nullable(),
  actions: z.array(z.enum(["approve", "markPaid"])),
});
export type Earning = z.infer<typeof earningSchema>;
export const earningsQuerySchema = pageQuerySchema.extend({ month: monthSchema.optional(), state: z.enum(earningStates).optional() });
/** `hasRules` false: the page says that nothing is agreed yet, and shows no figure. */
export const earningsResponseSchema = pageSchema(earningSchema).extend({ hasRules: z.boolean() });
/** `POST /earnings/{id}/actions`. Needs `requireProof`. Only a month that has ended can be approved, and then it is fixed. */
export const earningActionRequestSchema = z
  .strictObject({ action: z.enum(["approve", "markPaid"]), version: versionSchema, paidOn: daySchema.nullable() })
  .refine(({ action, paidOn }) => (action === "markPaid") === (paidOn !== null), { path: ["paidOn"] });

// ---- Reports ----

/**
 * `salesCents` is before discounts. `disputedCents` is what lost disputes took, and `otherCents` is money that belongs to
 * no course, such as a second payment for the same order, and corrections. So sales, less discounts, refunds and
 * disputes, plus other, is the sum of the ledger's lines. `netCents` is that sum less the fees that are known.
 */
const moneyShape = {
  orders: count,
  salesCents: balanceSchema,
  discountCents: balanceSchema,
  refundedCents: balanceSchema,
  disputedCents: balanceSchema,
  otherCents: balanceSchema,
  feesCents: balanceSchema.nullable(),
  netCents: balanceSchema,
};
/** `GET /finance-report?from=&to=`. The totals are the sum of the ledger's lines of these days, and equal the exported file. */
export const financeReportSchema = z.strictObject({
  from: daySchema,
  to: daySchema,
  asOf: moment,
  currency: currencySchema,
  total: z.strictObject(moneyShape),
  /** Paid by students, and in no accepted settlement yet, at `asOf`. */
  unsettledCents: balanceSchema,
  days: z.array(z.strictObject({ day: daySchema, ...moneyShape })).max(366),
  courses: z.array(z.strictObject({ courseId: id, title: titleSchema, ...moneyShape })).max(300),
  methods: z.array(z.strictObject({ method: z.enum(paymentMethods), ...moneyShape })),
});
export type FinanceReport = z.infer<typeof financeReportSchema>;

// ---- Subscriptions and referrals. Last, and off until the client has written the policy ----

/** `GET /offer-options`, for anyone. While one is off, no page mentions it and its requests are `FEATURE_UNAVAILABLE`. The last three came with S17, and are off while they are left out. */
export const offerOptionsSchema = z.strictObject({
  subscriptions: z.boolean(),
  referrals: z.boolean(),
  gifts: z.boolean().optional(),
  groups: z.boolean().optional(),
  schoolLicences: z.boolean().optional(),
});

const planShape = { title: titleSchema, description: titleSchema, priceCents: paidCentsSchema, every: z.enum(["month", "year"]), courseIds: z.array(id).min(1).max(50) };
/** `GET /subscription-plans` for anyone. `GET` and `POST /managed-plans`, `PUT /managed-plans/{id}` for staff. */
export const subscriptionPlanSchema = z.strictObject({ id, version: versionSchema, ...planShape, isOpen: z.boolean() });
export type SubscriptionPlan = z.infer<typeof subscriptionPlanSchema>;
export const subscriptionPlansResponseSchema = pageSchema(subscriptionPlanSchema);
export const createPlanRequestSchema = z.strictObject(planShape);
export const savePlanOfferRequestSchema = subscriptionPlanSchema.omit({ id: true });
export const subscriptionStates = ["awaitingPayment", "active", "paymentFailed", "held", "ending", "ended"] as const;
/** `GET /subscriptions` for the student, `GET /managed-subscriptions` for staff. The price is the one agreed to, whatever the plan costs now. */
export const subscriptionSchema = z.strictObject({
  id,
  version: versionSchema,
  plan: z.strictObject({ id, title: titleSchema }),
  priceCents: paidCentsSchema,
  every: planShape.every,
  /** `held`: the paid time is over, and sales are paused. It renews within 3 days after that time, or ends. */
  state: z.enum(subscriptionStates),
  startedAt: moment.nullable(),
  /** Access lasts until here, also after it was cancelled. */
  paidUntil: moment.nullable(),
  renewsAt: moment.nullable(),
  canCancel: z.boolean(),
});
export type Subscription = z.infer<typeof subscriptionSchema>;
export const subscriptionsResponseSchema = pageSchema(subscriptionSchema);
export const managedSubscriptionsResponseSchema = pageSchema(subscriptionSchema.extend({ learner: z.strictObject({ id, name: text.nullable(), email: z.email() }) }));
/** `POST /subscriptions`. The reply is `paymentPageSchema` of commerce.ts. */
export const startSubscriptionRequestSchema = z.strictObject({ planId: id, version: versionSchema, agreesToRenewal: z.literal(true) });
/** `POST /subscriptions/{id}/cancel`. As easy as starting, and never refused. */
export const cancelSubscriptionRequestSchema = z.strictObject({ version: versionSchema });

/** `GET /referral`. The student's own code. It never says who used it. */
export const referralSchema = z.strictObject({
  code: text,
  used: count,
  waiting: count,
  /** Coupons earned, for one's own use. They have no value in money. */
  coupons: z.array(z.strictObject({ code: text, amountCents: paidCentsSchema, endsAt: moment, isUsed: z.boolean() })).max(50),
});
export type Referral = z.infer<typeof referralSchema>;
