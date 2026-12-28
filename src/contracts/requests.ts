import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { forms, lineSchema, localeQuerySchema, subjectKeySchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { daySchema } from "./learning";
import { titleSchema, versionSchema } from "./materials";
import { clockSchema, examYearSchema } from "./planner";

/** A person's own preferences, their requests about their data, policy changes and feedback. The rules are in docs/contracts/s08-s13-operations.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;

// ---- Settings of a signed-in person ----

export const avatars = ["none", "book", "pencil", "star", "leaf", "wave", "mountain", "lantern"] as const;
/** `GET` and `PUT /account/preferences`, with `version` 0 while nothing was saved. The academic part is only for students. */
export const preferencesSchema = z.strictObject({
  version: z.int().nonnegative(),
  /** Drawings of ours. Nobody uploads a picture of themselves. */
  avatar: z.enum(avatars),
  academic: z.strictObject({ examYear: examYearSchema.nullable(), form: z.enum(forms).nullable(), subjects: z.array(subjectKeySchema).max(8).refine(noRepeats) }),
  display: z.strictObject({ motion: z.enum(["system", "reduced"]), text: z.enum(["normal", "large"]), contrast: z.enum(["system", "more"]) }),
});
export type Preferences = z.infer<typeof preferencesSchema>;

/** What can be turned off. Orders, refunds, security, tickets and policy changes always come. */
export const noticeGroups = ["learning", "community", "announcements", "reminders", "marketing"] as const;
/** `GET` and `PUT /account/notification-preferences`. `marketing` is the consent of `PUT /account/marketing-consent`, and is only read here. */
export const notificationPreferencesSchema = z.strictObject({
  version: z.int().nonnegative(),
  groups: z.array(z.strictObject({ group: z.enum(noticeGroups), onSite: z.boolean(), byEmail: z.boolean(), canEmail: z.boolean() })),
  /** In Hong Kong time. An email that is not urgent waits until they end. */
  quiet: z.strictObject({ from: clockSchema, to: clockSchema }).nullable(),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
export const saveNotificationPreferencesRequestSchema = z.strictObject({
  version: z.int().nonnegative(),
  groups: z.array(z.strictObject({ group: z.enum(noticeGroups).exclude(["marketing"]), onSite: z.boolean(), byEmail: z.boolean() })).refine((list) => noRepeats(list.map(({ group }) => group))),
  quiet: notificationPreferencesSchema.shape.quiet,
});

/** `GET /email-deliveries`. For a Super admin. It says who by identifier only, and never what was written. `GET /failed-emails` stays. */
export const emailDeliverySchema = z.strictObject({ id, kind: text, state: z.enum(["waiting", "held", "sent", "failed", "notWanted"]), createdAt: moment, sentAt: moment.nullable(), attempts: z.int().nonnegative(), personId: id.nullable() });
export const emailDeliveriesQuerySchema = pageQuerySchema.extend({ state: emailDeliverySchema.shape.state.optional() });
export const emailDeliveriesResponseSchema = pageSchema(emailDeliverySchema);

// ---- Requests about personal data ----

export const dataRequestKinds = ["copy", "correction", "deletion"] as const;
export const dataRequestStates = ["open", "inWork", "done", "refused", "withdrawn"] as const;
/** `GET /data-requests`. One's own. */
export const dataRequestSchema = z.strictObject({
  id,
  number: text,
  kind: z.enum(dataRequestKinds),
  state: z.enum(dataRequestStates),
  message: z.string(),
  createdAt: moment,
  /** The law's limit for an answer, 40 days after it came. */
  answerBy: daySchema,
  answer: z.string().nullable(),
  /** For `copy`, when it is ready. Opening it asks for the password again. */
  copy: z.strictObject({ readyAt: moment, endsAt: moment }).nullable(),
  canWithdraw: z.boolean(),
});
export type DataRequest = z.infer<typeof dataRequestSchema>;
export const dataRequestsResponseSchema = pageSchema(dataRequestSchema);
/**
 * `POST /data-requests`. Needs `requireProof`. One open request of each kind.
 * `givesUpAccess`, only for `deletion`: the person gives up paid access that has not ended. Staff end that access before they delete.
 */
export const openDataRequestSchema = z
  .strictObject({ kind: z.enum(dataRequestKinds), message: messageSchema(4000), givesUpAccess: z.boolean().optional() })
  .refine(({ kind, givesUpAccess }) => kind === "deletion" || !givesUpAccess, { path: ["givesUpAccess"] });
/** `POST /data-requests/{id}/withdraw` has no body. `POST /data-requests/{id}/copy`: the reply is the file itself, as JSON. It has everything about this person and nothing about another. Files that they sent are in it by name and size. */

/** What belongs to one person, and what happens to it when the account is deleted. The law or a purpose that goes on keeps some of it. */
export const dataGroups = ["account", "parentContact", "learning", "writtenWork", "notes", "community", "tickets", "aiChats", "orders", "audit"] as const;
/** What has to end before an account can be deleted. */
export const deletionBlockers = ["staffAccess", "ownsCourse", "openOrder", "openRefund", "paymentInReview", "openDispute", "paidAccess"] as const;
export const managedDataRequestSchema = dataRequestSchema.omit({ canWithdraw: true }).extend({
  version: versionSchema,
  person: z.strictObject({ id, name: text.nullable(), email: z.email().nullable() }),
  assignee: text.nullable(),
  /** For `deletion`, how much there is now and what would happen. */
  groups: z.array(z.strictObject({ group: z.enum(dataGroups), records: z.int().nonnegative(), outcome: z.enum(["delete", "anonymise", "keep"]), keptUntil: daySchema.nullable() })),
  actions: z.array(z.enum(["take", "makeCopy", "delete", "finish", "refuse"])),
  givesUpAccess: z.boolean().optional(),
  /** For a `deletion` that is not ended, and only in the reply about one request. While it names something, `delete` is not in `actions`. */
  blockedBy: z.array(z.enum(deletionBlockers)).optional(),
});
/** `GET /managed-data-requests` and `GET /managed-data-requests/{id}`. */
export type ManagedDataRequest = z.infer<typeof managedDataRequestSchema>;
export const managedDataRequestsQuerySchema = pageQuerySchema.extend({ state: z.enum(dataRequestStates).optional(), kind: z.enum(dataRequestKinds).optional() });
export const managedDataRequestsResponseSchema = pageSchema(managedDataRequestSchema);
/** `POST /managed-data-requests/{id}/actions`. `delete` needs `requireProof`, `confirm` set to the request's number, and no open order, refund or dispute. It cannot be undone. */
export const dataRequestActionSchema = z.strictObject({ action: z.enum(["take", "makeCopy", "delete", "finish", "refuse"]), version: versionSchema, answer: messageSchema(4000).nullable(), confirm: z.string().max(50).nullable() });

/** `GET /retention`. The yearly list of decision 15: accounts and records whose purpose may have ended. A person decides about each. */
export const retentionItemSchema = z.strictObject({ id, kind: z.enum(["account", "endedInvitation", "closedTicket", "writtenWork", "oldChat", "oldDataRequest"]), label: text, lastUsedOn: daySchema, records: z.int().positive() });
export type RetentionItem = z.infer<typeof retentionItemSchema>;
export const retentionQuerySchema = pageQuerySchema.extend({ kind: retentionItemSchema.shape.kind.optional() });
export const retentionResponseSchema = pageSchema(retentionItemSchema);
/** `POST /retention/{id}`. `keep` asks again in a year. An item that was used since is `NOT_FOUND`. Needs `requireProof`. */
export const retentionDecisionRequestSchema = z.strictObject({ decision: z.enum(["delete", "keep"]), reason: lineSchema(500).min(1) });

// ---- Changes of the terms and other policies ----

/** `GET /policy-changes?locale=`, for anyone. Versions that are scheduled and announced. People still accept the new one at their next sign-in after it starts. */
export const policyChangesResponseSchema = z.strictObject({
  items: z.array(z.strictObject({ key: z.enum(["terms", "privacy", "refunds", "community"]), title: text, summary: text, announcedAt: moment, startsAt: moment })),
});
/** `POST /policy-changes`. For a scheduled version of a policy. Its start must be 14 days or more away. It tells everyone once, on the site and by email. */
export const announcePolicyRequestSchema = z.strictObject({ itemId: id, version: versionSchema, summary: titleSchema });

// ---- Feedback ----

export const feedbackKinds = ["contentMistake", "tutorRating", "suggestion", "problem"] as const;
/** What it is about. The server checks that the person may open it. */
export const feedbackAboutSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("lesson"), courseId: id, lessonId: id }),
  z.strictObject({ kind: z.literal("document"), documentId: id, page: z.int().positive().nullable() }),
  z.strictObject({ kind: z.literal("question"), attemptId: id, questionId: id }),
  z.strictObject({ kind: z.literal("course"), courseId: id }),
  z.strictObject({ kind: z.literal("none") }),
]);
/** `POST /feedback`. Private. A rating is never published, and is not a review for the site. `stars` only for `tutorRating`. */
export const sendFeedbackRequestSchema = z
  .strictObject({ id, kind: z.enum(feedbackKinds), about: feedbackAboutSchema, message: messageSchema(4000).nullable(), stars: z.int().min(1).max(5).nullable() })
  .refine(({ kind, stars }) => (kind === "tutorRating") === (stars !== null), { path: ["stars"] })
  .refine(({ kind, message }) => kind === "tutorRating" || message !== null, { path: ["message"] });
/** `GET /feedback`. One's own, with the answer. */
export const feedbackStates = ["open", "done", "declined"] as const;
export const feedbackSchema = z.strictObject({ id, kind: z.enum(feedbackKinds), at: moment, message: z.string().nullable(), stars: z.int().min(1).max(5).nullable(), state: z.enum(feedbackStates), answer: z.string().nullable() });
export type Feedback = z.infer<typeof feedbackSchema>;
export const feedbackResponseSchema = pageSchema(feedbackSchema);
/** `GET /managed-feedback?locale=`. A tutor gets content mistakes of their own courses without a name, and ratings only as an average of five or more. */
export const managedFeedbackQuerySchema = pageQuerySchema.extend({ ...localeQuerySchema.shape, kind: z.enum(feedbackKinds).optional(), state: z.enum(feedbackStates).optional(), courseId: id.optional() });
export const managedFeedbackSchema = feedbackSchema.extend({ version: versionSchema, about: feedbackAboutSchema, title: text.nullable(), studentName: text.nullable() });
export type ManagedFeedback = z.infer<typeof managedFeedbackSchema>;
export const managedFeedbackResponseSchema = pageSchema(managedFeedbackSchema);
/** `POST /managed-feedback/{id}/answer` */
export const answerFeedbackRequestSchema = z.strictObject({ version: versionSchema, state: z.enum(["done", "declined"]), answer: messageSchema(2000).nullable() });
/** `GET /tutor-ratings` */
export const tutorRatingsResponseSchema = z.strictObject({ items: z.array(z.strictObject({ courseId: id, title: titleSchema, ratings: z.int().nonnegative(), average: z.number().min(1).max(5).nullable() })) });
