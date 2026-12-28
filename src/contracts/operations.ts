import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema, localeQuerySchema, slugSchema } from "./catalogue";
import { messageSchema, orderNumberSchema } from "./commerce";
import { daySchema } from "./learning";
import { titleSchema, versionSchema } from "./materials";
import { permissions } from "./permissions";
import { clockSchema } from "./planner";
import { staffWorkspaces } from "./staff";

/** Running the site: learners, access, settings, status and records. The rules are in docs/contracts/s08-s13-operations.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;
/** Kept in the audit log with the change. */
const reasonSchema = lineSchema(500).min(1);

// ---- Learners ----

/** `GET /learners`. Every search is recorded. Support finds only learners of tickets they have taken. */
export const learnersQuerySchema = pageQuerySchema.extend({
  /** A name, an email or an order number. */
  q: lineSchema(100).min(3).optional(),
  courseId: id.optional(),
  state: z.enum(["active", "blocked"]).optional(),
});
export const learnerSummarySchema = z.strictObject({ id, name: text.nullable(), email: z.email(), state: z.enum(["active", "blocked"]), joinedOn: daySchema, courses: count });
export type LearnerSummary = z.infer<typeof learnerSummarySchema>;
export const learnersResponseSchema = pageSchema(learnerSummarySchema);

/** `former` came from the old shop with S14. A gift, and a place in a group or school, came with S17. */
export const accessSources = ["order", "staff", "transfer", "subscription", "former", "gift", "group"] as const;
export const learnerAccessSchema = z.strictObject({
  id,
  version: versionSchema,
  course: z.strictObject({ id, title: titleSchema }),
  state: z.enum(["upcoming", "active", "ended"]),
  startsAt: moment,
  endsAt: moment,
  source: z.enum(accessSources),
  order: z.strictObject({ id, number: orderNumberSchema }).nullable(),
  /** False for one that a refund ended. Only a new order or a new grant opens it again. */
  canChange: z.boolean(),
});
export type LearnerAccess = z.infer<typeof learnerAccessSchema>;
/** `GET /learners/{id}`. No essays, answers, notes, chats or parent contact. */
export const learnerSchema = learnerSummarySchema.extend({
  version: versionSchema,
  access: z.array(learnerAccessSchema).max(200),
  notes: z.array(z.strictObject({ id, at: moment, byName: text, text })).max(100),
  devices: count,
  openTickets: count,
  /** Always empty for Support, who may only see learners of their own tickets. */
  mayBeSameAs: z.array(learnerSummarySchema).max(5),
  actions: z.array(z.enum(["changeAccess", "resetDevices", "block", "unblock", "addNote"])),
});
export type Learner = z.infer<typeof learnerSchema>;
/** `POST /learners/{id}/notes`. Only for staff. It is given out when the person asks for their data, so it says only what is needed. */
export const learnerNoteRequestSchema = z.strictObject({ text: messageSchema(1000) });
/** `POST /learners/{id}/actions`. Both sign the learner out everywhere. Needs `requireProof`. */
export const learnerActionRequestSchema = z.strictObject({ action: z.enum(["resetDevices", "block", "unblock"]), version: versionSchema, reason: reasonSchema });

/** One change of access. A transfer moves what is left to another account of the same person. */
export const accessChangeSchema = z.discriminatedUnion("change", [
  z.strictObject({ change: z.literal("grant"), courseId: id, endsOn: daySchema }),
  z.strictObject({ change: z.literal("extend"), courseId: id, endsOn: daySchema }),
  z.strictObject({ change: z.literal("end"), courseId: id }),
  z.strictObject({ change: z.literal("transfer"), courseId: id, toLearnerId: id }),
]);
/** `POST /access-changes/previews`. For one learner or many. It saves no change. */
export const maximumBulk = 200;
export const accessPreviewRequestSchema = z.strictObject({ learnerIds: z.array(id).min(1).max(maximumBulk).refine(noRepeats), change: accessChangeSchema });
export const accessProblems = ["alreadyHasIt", "hasNone", "refunded", "blocked", "earlierEnd", "notFound"] as const;
export const accessPreviewSchema = z.strictObject({
  id,
  expiresAt: moment,
  change: accessChangeSchema,
  courseTitle: titleSchema,
  willChange: z.array(z.strictObject({ learnerId: id, name: text.nullable(), endsAtNow: moment.nullable(), endsAtThen: moment.nullable() })).max(maximumBulk),
  skipped: z.array(z.strictObject({ learnerId: id, name: text.nullable(), why: z.enum(accessProblems) })).max(maximumBulk),
});
export type AccessPreview = z.infer<typeof accessPreviewSchema>;
/** `POST /access-changes`. All of `willChange` or none. Something changed since the preview is a `CONFLICT`. Needs `requireProof`. */
export const accessChangeRequestSchema = z.strictObject({ previewId: id, reason: reasonSchema });
export const accessChangeResponseSchema = z.strictObject({ changed: count });
/** `GET /enrolments`. Who has which course. */
export const enrolmentsQuerySchema = pageQuerySchema.extend({ courseId: id.optional(), state: learnerAccessSchema.shape.state.optional(), source: z.enum(accessSources).optional(), endsBefore: daySchema.optional() });
export const enrolmentSchema = learnerAccessSchema.extend({ learner: z.strictObject({ id, name: text.nullable(), email: z.email() }) });
export type Enrolment = z.infer<typeof enrolmentSchema>;
export const enrolmentsResponseSchema = pageSchema(enrolmentSchema);

// ---- Files that staff take out ----

export const exportKinds = ["learners", "enrolments", "orders", "ledger", "settlements", "earnings", "supportReport", "analytics", "auditLog"] as const;
/**
 * `POST /exports`. Needs `requireProof` and the permission of what is in it, and is recorded.
 * The reply is the file itself, `text/csv` in UTF-8, at most 5,000 rows. More is `VALIDATION_FAILED` on `to`.
 * In `auditLog`, `courseId` keeps the changes of that course itself.
 */
export const exportRequestSchema = z.strictObject({ kind: z.enum(exportKinds), from: daySchema, to: daySchema, courseId: id.nullable(), reason: reasonSchema });

// ---- Tutors and courses ----

/** `GET /managed-tutors`. Accounts that hold the tutor workspace. The public profile stays in the site content. */
export const managedTutorSchema = z.strictObject({ id, name: text.nullable(), courses: count, students: count, waitingWork: count, profileId: id.nullable() });
export type ManagedTutor = z.infer<typeof managedTutorSchema>;
export const managedTutorsResponseSchema = pageSchema(managedTutorSchema);
/** `POST /managed-courses/{id}/owner`. Moves the course and its materials. Sales until then stay with the earlier tutor. Needs `requireProof`. */
export const moveCourseRequestSchema = z.strictObject({ version: versionSchema, tutorId: id, reason: reasonSchema });
/** `POST /managed-courses/{id}/copies`. A new draft of one's own course, without a price, students or an address. The reply is `managedCourseSchema`. */
export const copyCourseRequestSchema = z.strictObject({ title: titleSchema });
/** `GET` and `PUT /featured-courses`. In this order on the home page. One that is not public is left out there. */
export const featuredCoursesSchema = z.strictObject({ version: count, courseIds: z.array(id).max(12).refine(noRepeats) });

export const libraryKinds = ["video", "document", "question", "test", "task"] as const;
export const libraryStates = ["draft", "ready", "archived", "failed"] as const;
/** `GET /content-library?locale=`. Everything tutors made, to look at. The tutor alone changes it. */
export const libraryQuerySchema = pageQuerySchema.extend({ ...localeQuerySchema.shape, kind: z.enum(libraryKinds).optional(), courseId: id.optional(), q: lineSchema(100).min(2).optional(), unused: z.stringbool().default(false), state: z.enum(libraryStates).optional() });
export const libraryItemSchema = z.strictObject({
  id,
  kind: z.enum(libraryKinds),
  title: text,
  course: z.strictObject({ id, title: text }).nullable(),
  ownerName: text,
  state: z.enum(libraryStates),
  isInPublishedCourse: z.boolean(),
  updatedAt: moment,
});
export type LibraryItem = z.infer<typeof libraryItemSchema>;
export const libraryResponseSchema = pageSchema(libraryItemSchema);

/** `GET /video-usage?month=`. A figure the company did not give is null, and the page says so. Never an estimate of ours. */
export const videoUsageSchema = z.strictObject({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  asOf: moment.nullable(),
  storedBytes: count.nullable(),
  sentBytes: count.nullable(),
  costUsCents: count.nullable(),
  videos: count,
  failedVideos: count,
  withoutCaptions: count,
  /** Players that were heard from in the last minute. */
  playingNow: count,
  /** From our own records of watching. */
  watchedSeconds: count,
  mostWatched: z.array(z.strictObject({ videoId: id, title: titleSchema, courseTitle: titleSchema, watchedSeconds: count })).max(20),
});
export type VideoUsage = z.infer<typeof videoUsageSchema>;

/** `GET` and `POST /site-media`, `PUT /site-media/{id}`. Pictures for articles, tutors and banners. Purpose `sitePicture`. */
export const siteMediaSchema = z.strictObject({
  id,
  version: versionSchema,
  fileId: id,
  /** A public address that never changes. */
  url: text,
  width: z.int().positive(),
  height: z.int().positive(),
  /** What the picture shows, for people who cannot see it. Empty only when it says nothing. */
  description: z.strictObject({ en: lineSchema(300), "zh-HK": lineSchema(300) }),
  credit: lineSchema(200),
  usedIn: count,
  archived: z.boolean(),
});
export type SiteMedia = z.infer<typeof siteMediaSchema>;
export const siteMediaQuerySchema = pageQuerySchema.extend({ q: lineSchema(100).min(2).optional(), archived: z.stringbool().default(false) });
export const siteMediaResponseSchema = pageSchema(siteMediaSchema);
export const addSiteMediaRequestSchema = siteMediaSchema.pick({ fileId: true, description: true, credit: true });
export const saveSiteMediaRequestSchema = siteMediaSchema.pick({ version: true, description: true, credit: true, archived: true });

/** `GET /site-menus?locale=` for anyone, `GET` and `PUT /managed-menus`. Order and visibility of the public links. An entry whose page is not public never shows. */
export const menuEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("page"), key: z.enum(["courses", "digitalNotes", "mockTests", "ourTutors", "insights", "about", "contact", "help"]) }),
  z.strictObject({ kind: z.literal("article"), slug: slugSchema, title: titleSchema }),
]);
export const siteMenusSchema = z.strictObject({ header: z.array(menuEntrySchema).max(10), footer: z.array(menuEntrySchema).max(20) });
export type SiteMenus = z.infer<typeof siteMenusSchema>;
export const managedMenusSchema = siteMenusSchema.extend({ version: count });

// ---- Records, permissions, settings ----

/** `GET /audit-log`, newest first. It never holds a password, a code, a message of a student or a parent's details. */
export const auditQuerySchema = pageQuerySchema.extend({ actorId: id.optional(), action: lineSchema(100).min(1).optional(), aboutId: id.optional(), from: daySchema.optional(), to: daySchema.optional() });
export const auditEntrySchema = z.strictObject({
  id: text,
  at: moment,
  actor: z.strictObject({ id, name: text.nullable() }).nullable(),
  /** The server's name for it, such as `refund.approve`. The page has wording for the known ones and shows the rest as they are. */
  action: text,
  about: z.strictObject({ kind: text, id: text, label: text.nullable() }).nullable(),
  reason: z.string().nullable(),
  requestId: z.string().nullable(),
  /** Values before and after, only those that are safe to show. */
  changes: z.array(z.strictObject({ field: text, before: z.string().nullable(), after: z.string().nullable() })).max(50),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export const auditResponseSchema = pageSchema(auditEntrySchema);

/** `GET /permission-table`. To read only: changing who may do what takes a reviewed change of the code. */
export const permissionTableSchema = z.strictObject({ items: z.array(z.strictObject({ permission: z.enum(permissions), workspaces: z.array(z.enum(staffWorkspaces)) })) });
export type PermissionTable = z.infer<typeof permissionTableSchema>;

const noticeText = z.strictObject({ en: lineSchema(300), "zh-HK": lineSchema(300) });
/** `GET` and `PUT /site-settings`. Needs `requireProof`. Switches that need an account or a legal answer stay settings of the server, and are not here. */
export const siteSettingsSchema = z.strictObject({
  version: versionSchema,
  supportFrom: clockSchema,
  supportTo: clockSchema,
  holidays: z.array(daySchema).max(60).refine(noRepeats),
  communityOpen: z.boolean(),
  gameOpen: z.boolean(),
  /** While `readOnly`, the server refuses every write with `FEATURE_UNAVAILABLE`, except what the agreement lists. */
  maintenance: z.strictObject({ state: z.enum(["off", "announced", "readOnly"]), startsAt: moment.nullable(), endsAt: moment.nullable(), message: noticeText }),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

export const integrationKeys = ["database", "files", "fileChecker", "video", "email", "queue", "cache", "payments", "ai"] as const;
/** `GET /integrations`, and `POST /integrations/{key}/check`, which tries it now. No key, address or password is ever in it. */
export const integrationSchema = z.strictObject({
  key: z.enum(integrationKeys),
  /** `simulated` is a stand-in, `notSet` has no settings, and `unknown` was never tried. */
  state: z.enum(["working", "failing", "simulated", "notSet", "unknown"]),
  checkedAt: moment.nullable(),
  lastWorkedAt: moment.nullable(),
  waiting: count,
  failed: count,
});
export type Integration = z.infer<typeof integrationSchema>;
export const integrationsResponseSchema = z.strictObject({ items: z.array(integrationSchema) });

/** `GET /status`, for anyone. In plain groups, without the names of companies. */
export const statusSchema = z.strictObject({
  checkedAt: moment,
  items: z.array(z.strictObject({ key: z.enum(["website", "learning", "payments", "email"]), state: z.enum(["working", "slow", "down", "unknown"]) })),
  maintenance: siteSettingsSchema.shape.maintenance,
});
export type Status = z.infer<typeof statusSchema>;

// ---- Figures ----

export const analyticsAreas = ["overview", "sales", "learning", "marketing", "support"] as const;
export const figureKeys = [
  "newStudents", "activeStudents", "ordersPaid", "revenueCents", "refundedCents", "paymentSuccess", "refundRate", "returningStudents",
  "lessonCompletion", "watchedSeconds", "testsFinished", "openTickets", "firstAnswerMinutes", "bannerShown", "bannerPressed", "couponOrders", "waitlist",
] as const;
/** `GET /analytics?area=&from=&to=`. Each area only for those who may see it. What each figure means is in the agreement, and the page shows it. */
export const analyticsQuerySchema = z.object({ area: z.enum(analyticsAreas), from: daySchema, to: daySchema });
export const analyticsSchema = z.strictObject({
  area: z.enum(analyticsAreas),
  from: daySchema,
  to: daySchema,
  asOf: moment,
  figures: z.array(z.strictObject({ key: z.enum(figureKeys), value: z.number().nullable(), before: z.number().nullable(), of: count.nullable(), days: z.array(z.strictObject({ day: daySchema, value: z.number().nullable() })).max(366) })),
  /** `sold` and `revenueCents` are null when 1 to 4 people bought it, because that would say too much about them. */
  courses: z.array(z.strictObject({ courseId: id, title: titleSchema, sold: count.nullable(), revenueCents: z.int().nullable(), completion: z.number().min(0).max(100).nullable() })).max(100),
});
export type Analytics = z.infer<typeof analyticsSchema>;
