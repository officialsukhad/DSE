import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema } from "./catalogue";
import { currencySchema, messageSchema, orderNumberSchema, paidCentsSchema } from "./commerce";
import { emailSchema } from "./identity";
import { daySchema } from "./learning";
import { titleSchema, versionSchema } from "./materials";

/**
 * Courses that one person pays for and another learns with, S17: gifts, group places and school licences.
 * Always a named course, never money to spend. All three are off until the client has written their terms.
 * The rules are in docs/contracts/s14-s17-launch.md. `GET /offer-options` says which are on.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
const courseSchema = z.strictObject({ id, title: titleSchema });
export const maximumPlaces = 500;
const placesSchema = z.int().min(1).max(maximumPlaces);

// ---- Seeing the price before paying ----

export const purchaseKinds = ["gift", "group"] as const;
/** `POST /place-quotes`. Saves nothing, and never says whether an email has an account. */
export const placeQuoteRequestSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("gift"), courseId: id }),
  z.strictObject({ kind: z.literal("group"), courseId: id, places: placesSchema.min(2) }),
]);
export const placeQuoteSchema = z.strictObject({
  /** Sent back with the order. Any change of price, terms or course makes another one. */
  quote: text,
  course: courseSchema,
  places: placesSchema,
  currency: currencySchema,
  eachCents: paidCentsSchema,
  totalCents: paidCentsSchema,
  accessDays: z.int().positive(),
  /** Access of each person starts when they accept. This is the last day to accept. */
  acceptBy: daySchema,
  /** The published terms that the buyer agrees to. */
  terms: text,
}).refine(({ places, eachCents, totalCents }) => totalCents === places * eachCents, { path: ["totalCents"] });
export type PlaceQuote = z.infer<typeof placeQuoteSchema>;

// ---- Gifts ----

export const giftStates = ["awaitingPayment", "waiting", "accepted", "declined", "expired", "cancelled"] as const;
/** `POST /gifts`. The reply is the payment page. The message goes only to the person it is for. */
export const addGiftRequestSchema = z.strictObject({ quote: text, courseId: id, email: emailSchema, message: messageSchema(500).nullable(), agreesToTerms: z.literal(true) });
/** `GET /gifts`. What this person gave. It never says what the other person does with the course. */
export const giftSchema = z.strictObject({
  id,
  version: versionSchema,
  course: courseSchema,
  /** As the buyer typed it. */
  email: z.email(),
  state: z.enum(giftStates),
  order: z.strictObject({ id, number: orderNumberSchema }).nullable(),
  totalCents: paidCentsSchema,
  acceptBy: daySchema,
  createdAt: moment,
  /** Only before it was accepted. The money goes back the way it came, by the refund of S04. */
  canCancel: z.boolean(),
}).refine(({ state, canCancel }) => !canCancel || state === "waiting" || state === "declined" || state === "expired", { path: ["canCancel"] });
export type Gift = z.infer<typeof giftSchema>;
export const giftsResponseSchema = pageSchema(giftSchema);
/** `POST /gifts/{id}/cancel` */
export const cancelGiftRequestSchema = z.strictObject({ version: versionSchema });

// ---- What waits for a person ----

export const invitationStates = ["waiting", "accepted", "declined", "expired", "withdrawn"] as const;
/** `GET /course-invitations`. A gift, or a place in a group or school. Only for the verified email it was sent to. */
export const courseInvitationSchema = z.strictObject({
  id,
  version: versionSchema,
  kind: z.enum(["gift", "group", "school"]),
  /** Who gives it: the name of a person, or of a school. */
  from: text,
  message: z.string().nullable(),
  /** One, but for a school licence, which can have several. The answer is for all of them. */
  courses: z.array(courseSchema).min(1).max(50),
  accessDays: z.int().positive().nullable(),
  /** For a school: the last day for everyone. */
  endsOn: daySchema.nullable(),
  acceptBy: daySchema,
  state: z.enum(invitationStates),
  /** They have one of these courses now. Accepting adds the days to it. */
  alreadyHasIt: z.boolean(),
}).refine(({ accessDays, endsOn }) => (accessDays === null) !== (endsOn === null), { path: ["endsOn"] });
export type CourseInvitation = z.infer<typeof courseInvitationSchema>;
export const courseInvitationsResponseSchema = pageSchema(courseInvitationSchema);
/** `POST /course-invitations/{id}/answer`. Accepting twice gives the same access once. */
export const answerInvitationRequestSchema = z.strictObject({ version: versionSchema, answer: z.enum(["accept", "decline"]) });

// ---- Groups and schools ----

export const groupStates = ["awaitingPayment", "active", "ended", "cancelled"] as const;
/** `GET /course-groups`, `GET /course-groups/{id}` for the person who runs it. `GET /managed-groups` for staff with `subscription.manage`. */
export const courseGroupSchema = z.strictObject({
  id,
  version: versionSchema,
  kind: z.enum(["group", "school"]),
  /** The name others see on their invitation. */
  name: text,
  courses: z.array(courseSchema).min(1).max(50),
  places: placesSchema,
  /** Places that someone accepted, or that an invitation still holds. */
  used: count,
  state: z.enum(groupStates),
  startsOn: daySchema.nullable(),
  endsOn: daySchema.nullable(),
  acceptBy: daySchema.nullable(),
  totalCents: z.int().nonnegative(),
  createdAt: moment,
  canInvite: z.boolean(),
}).refine(({ used, places }) => used <= places, { path: ["used"] })
  .refine(({ state, canInvite }) => !canInvite || state === "active", { path: ["canInvite"] });
export type CourseGroup = z.infer<typeof courseGroupSchema>;
export const courseGroupsResponseSchema = pageSchema(courseGroupSchema);
/** `POST /course-groups`. Buys places. The reply is the payment page. */
export const addGroupRequestSchema = z.strictObject({ quote: text, courseId: id, places: placesSchema.min(2), name: lineSchema(100).min(1), agreesToTerms: z.literal(true) });
/** `GET /course-groups/{id}/members`. The person who runs a group sees who has a place, and never how anyone learns. */
export const groupMemberSchema = z.strictObject({ id, version: versionSchema, email: z.email(), state: z.enum(invitationStates), invitedAt: moment, canRemove: z.boolean() });
export type GroupMember = z.infer<typeof groupMemberSchema>;
export const groupMembersResponseSchema = pageSchema(groupMemberSchema);
/** `POST /course-groups/{id}/members`. All or none. An email that is already there is left as it is. The reply is the group. */
export const inviteMembersRequestSchema = z.strictObject({ version: versionSchema, emails: z.array(emailSchema).min(1).max(100) }).refine(({ emails }) => new Set(emails.map((email) => email.toLowerCase())).size === emails.length, { path: ["emails"] });
/** `POST /course-groups/{id}/members/{memberId}/remove`. Takes back an invitation that nobody accepted, and frees its place. An accepted place stays with its person. */
export const removeMemberRequestSchema = z.strictObject({ version: versionSchema });

// ---- School licences, by staff ----

/**
 * `POST /managed-groups`. Needs `requireProof`. The contact runs it with their own account, and is told by email.
 * It waits for `confirmPayment` before anyone can be invited.
 */
export const addLicenceRequestSchema = z
  .strictObject({
    name: lineSchema(100).min(1),
    /** What the school pays for each course, for all places. The total is their sum, so that no money is ever divided by a guess. */
    courses: z.array(z.strictObject({ courseId: id, cents: z.int().min(0).max(10_000_000_00) })).min(1).max(50),
    places: placesSchema,
    startsOn: daySchema,
    endsOn: daySchema,
    /** The number of the signed agreement or invoice. */
    agreement: lineSchema(100).min(1),
    contactEmail: emailSchema,
    reason: messageSchema(500),
  })
  .refine(({ courses }) => new Set(courses.map(({ courseId }) => courseId)).size === courses.length, { path: ["courses"] })
  .refine(({ startsOn, endsOn }) => startsOn <= endsOn, { path: ["endsOn"] });
export const managedGroupSchema = z.strictObject({ group: courseGroupSchema, contact: z.strictObject({ name: text.nullable(), email: z.email() }), agreement: text.nullable(), actions: z.array(z.enum(["confirmPayment", "end"])) });
export type ManagedGroup = z.infer<typeof managedGroupSchema>;
export const managedGroupsQuerySchema = pageQuerySchema.extend({ kind: z.enum(["group", "school"]).optional(), state: z.enum(groupStates).optional() });
export const managedGroupsResponseSchema = pageSchema(managedGroupSchema);
/** `POST /managed-groups/{id}/actions`. Needs `requireProof`. `confirmPayment` writes to the ledger with the bank's reference. `end` stops new invitations and, for a school, the access. */
export const managedGroupActionRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("confirmPayment"), version: versionSchema, paidOn: daySchema, bankReference: lineSchema(100).min(1) }),
  z.strictObject({ action: z.literal("end"), version: versionSchema, reason: messageSchema(500) }),
]);
