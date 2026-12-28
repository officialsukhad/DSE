import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema } from "./catalogue";
import { centsSchema, messageSchema } from "./commerce";
import { emailSchema } from "./identity";
import { daySchema } from "./learning";
import { titleSchema, versionSchema } from "./materials";

/**
 * Moving orders and access from the former Shopify shop, S14. Nothing is ever written to Shopify, and no password is taken from it.
 * The rules are in docs/contracts/s14-s17-launch.md.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
const reasonSchema = messageSchema(500);
const hashSchema = z.string().regex(/^[0-9a-f]{64}$/);
/** The former shop may have sold in other currencies. Each has its own sum, and none is ever converted. */
export const sourceCurrencySchema = z.string().regex(/^[A-Z]{3}$/);
/** The shop's own identifiers, as text, because they can be longer than a safe whole number. */
const sourceIdSchema = z.string().regex(/^\d{1,30}$/);
const differenceSchema = z.int().min(-1_000_000_000_00).max(1_000_000_000_00);
const amountSchema = differenceSchema.min(0);

// ---- Overview ----

/** `off` without a key. `limited` sees only the orders of the last 60 days, so it may not bring in the first batch. */
export const connectionStates = ["off", "limited", "ready", "failing"] as const;
/** `GET /migration`. Needs `migration.run`, like everything here for staff. */
export const migrationSchema = z.strictObject({
  version: versionSchema,
  /** The former shop, such as `example.myshopify.com`. Null until the server is told, and then nothing can be added. */
  store: text.nullable(),
  connection: z.enum(connectionStates),
  /** True everywhere but in production. The page says that nothing here reaches a real student. */
  isRehearsal: z.boolean(),
  /** Orders paid after this wait in quarantine. Null until someone sets it, and until then nothing can be imported. */
  cutoffAt: moment.nullable(),
  products: z.strictObject({ waiting: count, matched: count, ignored: count }),
  /** How long an invited person has to answer. */
  invitationDays: z.int().min(1).max(90),
});
export type Migration = z.infer<typeof migrationSchema>;
/** `PUT /migration/cutoff`. Needs `requireProof`. The reply is the overview. `ACTION_FORBIDDEN` while a batch is being imported. */
export const cutoffRequestSchema = z.strictObject({ version: versionSchema, cutoffAt: moment, reason: reasonSchema });

// ---- Which product is which course ----

export const productStates = ["waiting", "matched", "ignored"] as const;
export const accessStarts = ["orderPaid", "opened"] as const;
/** What a product gives. `orderPaid` counts the days from the old payment, `opened` from the day the learner accepts here. */
export const productAccessSchema = z.strictObject({ start: z.enum(accessStarts), days: z.int().min(1).max(3650) });
/** `GET /migration-products`. One variant of one product, found while a batch was checked. */
export const migrationProductSchema = z
  .strictObject({
    id,
    version: versionSchema,
    /** Null for one that came from a file without these identifiers. The name and the SKU then tell products apart. */
    productId: sourceIdSchema.nullable(),
    variantId: sourceIdSchema.nullable(),
    sku: text.nullable(),
    title: text,
    variant: text.nullable(),
    orders: count,
    state: z.enum(productStates),
    course: z.strictObject({ id, title: titleSchema }).nullable(),
    access: productAccessSchema.nullable(),
    decidedBy: text.nullable(),
    /** False once an order with it was imported. */
    canChange: z.boolean(),
  })
  .refine(({ state, course, access }) => (state === "matched") === (course !== null) && (course === null) === (access === null), { path: ["course"] });
export type MigrationProduct = z.infer<typeof migrationProductSchema>;
export const migrationProductsQuerySchema = pageQuerySchema.extend({ state: z.enum(productStates).optional(), q: lineSchema(100).min(1).optional() });
export const migrationProductsResponseSchema = pageSchema(migrationProductSchema);
/** `PUT /migration-products/{id}`. The reply is the product. Batches that were checked and are not imported have to be checked again. */
export const matchProductRequestSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("matched"), version: versionSchema, courseId: id, access: productAccessSchema }),
  z.strictObject({ state: z.literal("ignored"), version: versionSchema, reason: reasonSchema }),
]);

// ---- Batches ----

/**
 * `outdated` was checked, and a product, a decision or the cutoff has changed since, so it is checked again before it is imported.
 * `imported` has written the orders and opened nothing. `opened` came after its comparison was accepted.
 */
export const batchStates = ["checking", "checked", "outdated", "unreadable", "importing", "paused", "imported", "opened", "reversing", "reversed"] as const;
export type BatchState = (typeof batchStates)[number];
export const orderOutcomes = ["ready", "needsDecision", "duplicate", "leftOut", "rejected", "imported", "failed", "reversed", "kept"] as const;
export type OrderOutcome = (typeof orderOutcomes)[number];
const outcomeCounts = z.strictObject(Object.fromEntries(orderOutcomes.map((key) => [key, count])) as Record<OrderOutcome, typeof count>);
export const currencyTotalSchema = z.strictObject({ currency: sourceCurrencySchema, orders: count, paidCents: amountSchema, refundedCents: amountSchema });
/** `GET /migration-batches`, `GET /migration-batches/{id}`, and the reply to every action on one. */
export const migrationBatchSchema = z
  .strictObject({
    id,
    version: versionSchema,
    reference: text,
    source: z.enum(["file", "connection"]),
    fileName: text.nullable(),
    /** Stands for the orders, the matched products and every decision. An import names it, so that nothing else can be imported. */
    hash: hashSchema.nullable(),
    state: z.enum(batchStates),
    /** What was found in the source. Nothing of a note but that there was one. */
    found: z.strictObject({ rows: count, orders: count, buyers: count, products: count, refunds: count, withoutEmail: count, withNote: count }),
    counts: outcomeCounts,
    totals: z.array(currencyTotalSchema).max(20),
    /** Orders done, out of those to import or to reverse. */
    progress: z.strictObject({ done: count, total: count }).refine(({ done, total }) => done <= total),
    createdAt: moment,
    createdBy: text.nullable(),
    importedAt: moment.nullable(),
    openedAt: moment.nullable(),
    actions: z.array(z.enum(["recheck", "import", "pause", "resume", "open", "reverse"])),
  })
  .refine(({ found, counts }) => found.orders === orderOutcomes.reduce((sum, key) => sum + counts[key], 0), { path: ["counts"] });
export type MigrationBatch = z.infer<typeof migrationBatchSchema>;
export const migrationBatchesResponseSchema = pageSchema(migrationBatchSchema);
/** The columns of Shopify's own order export that are read. Everything else in the file is thrown away unread. */
export const shopifyOrderColumns = ["Name", "Email", "Financial Status", "Paid at", "Currency", "Total", "Refunded Amount", "Lineitem quantity", "Lineitem name", "Lineitem sku"] as const;
export const optionalShopifyColumns = ["Id", "Cancelled at", "Notes"] as const;
export const maximumMigrationOrders = 20_000;
/**
 * `POST /migration-batches`. A file has purpose `shopifyOrders`. It starts as `checking` and changes nothing but itself.
 * The same content twice is the first batch, until that one was opened or reversed.
 */
export const addBatchRequestSchema = z
  .discriminatedUnion("source", [
    z.strictObject({ source: z.literal("file"), fileId: id }),
    z.strictObject({ source: z.literal("connection"), from: daySchema, to: daySchema }),
  ])
  .refine((batch) => batch.source === "file" || batch.from <= batch.to, { path: ["to"] });
/** `POST /migration-batches/{id}/recheck`, `POST /migration-batches/{id}/pause` and `POST /migration-batches/{id}/resume` */
export const batchVersionRequestSchema = z.strictObject({ version: versionSchema });
/** `POST /migration-batches/{id}/import`. Needs `requireProof`. An order that any batch imported before is not imported again. */
export const importBatchRequestSchema = z.strictObject({ version: versionSchema, hash: hashSchema });
/** `POST /migration-batches/{id}/reverse`. Needs `requireProof`. */
export const reverseBatchRequestSchema = z.strictObject({ version: versionSchema, reason: reasonSchema });

// ---- Orders of a batch ----

/** These stop an order until someone decides about it. */
export const stoppingExceptions = ["buyerNotLearner", "possibleDuplicate", "productNotMatched", "paymentUnknown", "changedSince", "noEmail"] as const;
/** These stop nothing. A person sees them. `afterCutoff` waits for a later batch, and `invalidRow` can only be put right in the shop. */
export const tellingExceptions = ["amountsDiffer", "partlyRefunded", "accessOver", "alreadyHasCourse", "otherCurrency", "afterCutoff", "invalidRow"] as const;
export const orderExceptions = [...stoppingExceptions, ...tellingExceptions] as const;
export type OrderException = (typeof orderExceptions)[number];
export const sourcePaymentStates = ["paid", "partlyRefunded", "refunded", "pending", "cancelled", "unknown"] as const;
/**
 * What a member of staff decides about one order. An email that is the same is only a hint: nobody gets access
 * before they have accepted it with their own account and verified email.
 */
export const orderDecisionSchema = z.discriminatedUnion("kind", [
  /** The buyer learns here themselves. */
  z.strictObject({ kind: z.literal("buyer") }),
  /** Someone who has an account here, chosen by staff. */
  z.strictObject({ kind: z.literal("learner"), learnerId: id }),
  /** Someone else, such as the buyer's child, by an email that the buyer confirmed to staff. */
  z.strictObject({ kind: z.literal("invite"), email: emailSchema }),
  /** Kept for the comparison. Nobody gets access. */
  z.strictObject({ kind: z.literal("recordOnly") }),
  z.strictObject({ kind: z.literal("sameAs"), sourceNumber: lineSchema(50).min(1) }),
  /** For `changedSince`: take over what changed in the shop. A full refund there ends the access here. */
  z.strictObject({ kind: z.literal("takeOver") }),
  z.strictObject({ kind: z.literal("leaveOut") }),
]);
export type OrderDecision = z.infer<typeof orderDecisionSchema>;
export const decisionKinds = ["buyer", "learner", "invite", "recordOnly", "sameAs", "takeOver", "leaveOut"] as const satisfies readonly OrderDecision["kind"][];
export const acceptanceStates = ["notAsked", "waiting", "accepted", "declined", "expired"] as const;
/** `GET /migration-batches/{id}/orders`. Emails are masked, such as `a•••@example.com`. No address, phone number or words of a note are kept. */
export const migrationOrderSchema = z.strictObject({
  id,
  version: versionSchema,
  sourceNumber: text,
  paidAt: moment.nullable(),
  payment: z.enum(sourcePaymentStates),
  currency: sourceCurrencySchema.nullable(),
  paidCents: centsSchema.nullable(),
  refundedCents: centsSchema.nullable(),
  buyer: text.nullable(),
  /** `endsAt` is null while nobody can know it, such as before the learner accepts. */
  lines: z.array(z.strictObject({ title: text, quantity: z.int().positive(), course: titleSchema.nullable(), endsAt: moment.nullable() })).max(100),
  outcome: z.enum(orderOutcomes),
  exceptions: z.array(z.enum(orderExceptions)),
  /** Rows of the file, to find it there. Empty for the connection. */
  rows: z.array(z.int().positive()).max(100),
  decision: orderDecisionSchema.nullable(),
  reason: z.string().nullable(),
  decidedBy: text.nullable(),
  /** Whom it is for: the name of someone with an account here, or else a masked email. */
  learner: z.strictObject({ id: id.nullable(), label: text }).nullable(),
  acceptance: z.enum(acceptanceStates),
  /** The decisions that fit this order. Empty once nothing can be decided any more. */
  choices: z.array(z.enum(decisionKinds)),
});
export type MigrationOrder = z.infer<typeof migrationOrderSchema>;
export const migrationOrdersQuerySchema = pageQuerySchema.extend({
  outcome: z.enum(orderOutcomes).optional(),
  exception: z.enum(orderExceptions).optional(),
  /** The number of an order. */
  q: lineSchema(50).min(1).optional(),
});
export const migrationOrdersResponseSchema = pageSchema(migrationOrderSchema);
/**
 * `PUT /migration-orders/{id}/decision`. Needs `requireProof`. The reply is the order. Before the import its batch is then `outdated`.
 * After the opening, only one that was declined or not answered can be decided again, and the new person is asked at once.
 */
export const decideOrderRequestSchema = z.strictObject({ version: versionSchema, decision: orderDecisionSchema, reason: reasonSchema });

// ---- Comparing before anything opens ----

export const comparedThings = ["orders", "paid", "refunded", "access", "accessDays"] as const;
const isPerCurrency = (what: (typeof comparedThings)[number]) => what !== "access" && what !== "accessDays";
/** Cents for `paid` and `refunded`, a number of days for `accessDays`, and a count for the others. */
const comparedSchema = z
  .strictObject({ what: z.enum(comparedThings), currency: sourceCurrencySchema.nullable(), source: amountSchema, here: amountSchema, difference: differenceSchema })
  .refine(({ source, here, difference }) => difference === here - source, { path: ["difference"] })
  .refine(({ what, currency }) => isPerCurrency(what) === (currency !== null), { path: ["currency"] });
export const comparisonProblems = ["missingHere", "missingInSource", "paidDiffers", "refundDiffers", "accessDiffers"] as const;
export const comparisonProblemSchema = z.strictObject({
  id,
  why: z.enum(comparisonProblems),
  sourceNumber: text,
  /** Both sides as text, such as two amounts or two days. */
  source: text.nullable(),
  here: text.nullable(),
  explanation: z.string().nullable(),
});
export type ComparisonProblem = z.infer<typeof comparisonProblemSchema>;
/** `GET /migration-batches/{id}/comparison`. The side of the shop is worked out from its file again, never from what was written here. */
export const migrationComparisonSchema = z
  .strictObject({
    at: moment,
    isBalanced: z.boolean(),
    sums: z.array(comparedSchema).max(100),
    problems: z.array(comparisonProblemSchema).max(500),
  })
  .refine(({ isBalanced, sums, problems }) => isBalanced === (problems.length === 0 && sums.every(({ difference }) => difference === 0)), { path: ["isBalanced"] });
export type MigrationComparison = z.infer<typeof migrationComparisonSchema>;
/** `PUT /migration-batches/{id}/comparison/problems/{problemId}`. The reply is the problem. */
export const explainComparisonRequestSchema = z.strictObject({ explanation: messageSchema(1000) });
/**
 * `POST /migration-batches/{id}/open`. Needs `requireProof`, and an explanation for each problem. It sends the invitations,
 * and whoever accepts gets their access. The note is needed when the two sides differ.
 */
export const openBatchRequestSchema = z.strictObject({ version: versionSchema, note: messageSchema(1000).nullable() });

export const keptReasons = ["extendedHere", "movedHere", "alsoBoughtHere"] as const;
/** `GET /migration-batches/{id}/reversal`. What a reversal would do now. It changes nothing. */
export const reversalSchema = z.strictObject({
  orders: count,
  access: count,
  invitations: count,
  /** Access that stays, because something happened to it here since. */
  kept: z.array(z.strictObject({ sourceNumber: text, why: z.enum(keptReasons) })).max(500),
});
export type Reversal = z.infer<typeof reversalSchema>;

/** `GET /migration-batches/{id}/report`. `text/csv` in UTF-8 with these columns and one line for each order. It has no email and no name. */
export const migrationReportColumns = ["source_order", "outcome", "exceptions", "decision", "currency", "paid_cents", "refunded_cents", "acceptance"] as const;

// ---- For the person a course is for ----

export const formerPurchaseStates = ["waiting", "accepted", "declined", "expired"] as const;
/** `GET /former-purchases`. What waits for this verified email, and what this person answered. It never says who paid, or how much. */
export const formerPurchaseSchema = z.strictObject({
  id,
  version: versionSchema,
  state: z.enum(formerPurchaseStates),
  courses: z.array(z.strictObject({ id, title: titleSchema, access: z.discriminatedUnion("kind", [z.strictObject({ kind: z.literal("until"), endsAt: moment }), z.strictObject({ kind: z.literal("days"), days: z.int().positive() })]) })).min(1).max(100),
  answerBy: moment.nullable(),
});
export type FormerPurchase = z.infer<typeof formerPurchaseSchema>;
export const formerPurchasesResponseSchema = pageSchema(formerPurchaseSchema);
/** `POST /former-purchases/{id}/answer`. The reply is the purchase. Accepting twice gives the same access once. */
export const answerFormerPurchaseRequestSchema = z.strictObject({ version: versionSchema, answer: z.enum(["accept", "decline"]) });
