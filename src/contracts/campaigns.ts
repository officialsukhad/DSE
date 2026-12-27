import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { forms, lineSchema, localeQuerySchema, slugSchema, subjectKeySchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { titleSchema, versionSchema } from "./materials";
import { signedInWorkspaces } from "./routes";

/** Campaigns, banners and announcements of S13. The rules are in docs/contracts/s08-s13-operations.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;

/** Where a banner or a message leads. Only pages of this site. */
export const campaignTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("course"), slug: slugSchema }),
  z.strictObject({ kind: z.literal("article"), slug: slugSchema }),
  z.strictObject({ kind: z.literal("catalogue"), subject: subjectKeySchema.nullable() }),
  z.strictObject({ kind: z.literal("dailyGame") }),
  z.strictObject({ kind: z.literal("none") }),
]);
export type CampaignTarget = z.infer<typeof campaignTargetSchema>;

/**
 * Who it is for. Every list that is not empty must fit. A visitor who is not signed in fits only `everyone` and `visitors`.
 * Nobody is chosen by results, essays, questions or anything about a parent.
 */
export const audienceSchema = z.strictObject({
  who: z.enum(["everyone", "visitors", "students"]),
  forms: z.array(z.enum(forms)).refine(noRepeats),
  subjects: z.array(subjectKeySchema).max(12).refine(noRepeats),
  hasCourseIds: z.array(id).max(20).refine(noRepeats),
  lacksCourseIds: z.array(id).max(20).refine(noRepeats),
});
export type Audience = z.infer<typeof audienceSchema>;

export const bannerPlaces = ["homeTop", "catalogue", "notes", "mockTests", "studentHome", "strip"] as const;
export const campaignStates = ["draft", "scheduled", "running", "paused", "ended"] as const;
export const campaignActions = ["schedule", "pause", "resume", "end"] as const;

/** `GET` and `POST /campaigns`, `GET` and `PUT /campaigns/{id}`. */
export const campaignSchema = z.strictObject({
  id,
  version: versionSchema,
  name: lineSchema(100).min(1),
  state: z.enum(campaignStates),
  startsAt: moment.nullable(),
  endsAt: moment.nullable(),
  audience: audienceSchema,
  /** How often one signed-in person is shown each banner in a day. For a visitor, whom the server does not know, the page counts. */
  showsPerDay: z.int().min(1).max(20),
  /** A coupon that exists. Orders that used it are counted for the campaign. */
  couponId: id.nullable(),
  banners: count,
  shown: count,
  pressed: count,
  /** Paid orders within 7 days after a press by the same person. Null while nothing was pressed. */
  orders: count.nullable(),
  /** What those orders paid, without what was paid back. */
  revenueCents: z.int().nullable(),
  actions: z.array(z.enum(campaignActions)),
});
export type Campaign = z.infer<typeof campaignSchema>;
export const campaignsQuerySchema = pageQuerySchema.extend({ state: z.enum(campaignStates).optional() });
export const campaignsResponseSchema = pageSchema(campaignSchema);
export const createCampaignRequestSchema = campaignSchema.pick({ name: true, startsAt: true, endsAt: true, audience: true, showsPerDay: true, couponId: true });
export const saveCampaignRequestSchema = createCampaignRequestSchema.extend({ version: versionSchema });
/** `POST /campaigns/{id}/actions` */
export const campaignActionRequestSchema = z.strictObject({ action: z.enum(campaignActions), version: versionSchema });

/** `GET` and `POST /managed-banners`, `PUT /managed-banners/{id}`. It shows only while its campaign runs. */
export const managedBannerSchema = z.strictObject({
  id,
  version: versionSchema,
  campaignId: id,
  place: z.enum(bannerPlaces),
  /** Higher comes first. Two that are equal are shown by age, oldest first. */
  priority: z.int().min(0).max(100),
  title: titleSchema,
  words: z.strictObject({ en: lineSchema(300), "zh-HK": lineSchema(300) }),
  button: z.strictObject({ en: lineSchema(40), "zh-HK": lineSchema(40) }),
  /** From the media library. Null for the drawing of the site. */
  mediaId: id.nullable(),
  /** Another picture for narrow screens. Null for the same one. */
  phoneMediaId: id.nullable(),
  target: campaignTargetSchema,
  archived: z.boolean(),
  shown: count,
  pressed: count,
});
export type ManagedBanner = z.infer<typeof managedBannerSchema>;
export const managedBannersQuerySchema = pageQuerySchema.extend({ campaignId: id.optional(), archived: z.stringbool().default(false) });
export const managedBannersResponseSchema = pageSchema(managedBannerSchema);
export const createBannerRequestSchema = managedBannerSchema.omit({ id: true, version: true, archived: true, shown: true, pressed: true });
export const saveBannerRequestSchema = createBannerRequestSchema.extend({ version: versionSchema, archived: z.boolean() });

/**
 * `GET /banners?locale=&place=`, for this person, now. At most three, best first, and none is a success.
 * It is asked for by the browser after the page has loaded, so no kept copy of a page holds what is meant for one person.
 */
export const bannersQuerySchema = localeQuerySchema.extend({ place: z.enum(bannerPlaces) });
const bannerPictureSchema = z.strictObject({ url: text, width: z.int().positive(), height: z.int().positive(), description: z.string() });
export const bannerSchema = z.strictObject({
  id,
  /** Made for this showing. Sent back once for `shown` and once for `pressed`. */
  showId: id,
  title: text,
  words: z.string(),
  button: z.string(),
  picture: bannerPictureSchema.nullable(),
  phonePicture: bannerPictureSchema.nullable(),
  target: campaignTargetSchema,
});
export type Banner = z.infer<typeof bannerSchema>;
export const bannersResponseSchema = z.strictObject({ items: z.array(bannerSchema).max(3) });
/** `POST /banner-events`. The same `showId` and `event` counts once, however often it comes. `hidden` keeps the banner away from this person for good. */
export const bannerEventRequestSchema = z.strictObject({ showId: id, event: z.enum(["shown", "pressed", "hidden"]) });

// ---- Announcements ----

/** Who hears it. A tutor may only choose their own courses. */
export const announcementAudienceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("course"), courseId: id }),
  z.strictObject({ kind: z.literal("students") }),
  z.strictObject({ kind: z.literal("staff"), workspaces: z.array(z.enum(signedInWorkspaces)).min(1).refine(noRepeats) }),
]);
export const announcementStates = ["draft", "scheduled", "sent", "withdrawn"] as const;
/**
 * `GET` and `POST /managed-announcements`, `PUT /managed-announcements/{id}`. It is a notification on the site.
 * `isMarketing` reaches only people who agreed to marketing. `alsoEmail` is refused while the daily room for email is too small.
 */
export const managedAnnouncementSchema = z.strictObject({
  id,
  version: versionSchema,
  title: titleSchema,
  words: z.strictObject({ en: messageSchema(4000), "zh-HK": messageSchema(4000) }),
  audience: announcementAudienceSchema,
  target: campaignTargetSchema,
  isMarketing: z.boolean(),
  alsoEmail: z.boolean(),
  state: z.enum(announcementStates),
  sendAt: moment.nullable(),
  sentAt: moment.nullable(),
  /** Before it is sent, how many it would reach now. */
  reaches: count,
  read: count,
  byName: text,
  actions: z.array(z.enum(["send", "schedule", "withdraw"])),
});
export type ManagedAnnouncement = z.infer<typeof managedAnnouncementSchema>;
export const managedAnnouncementsQuerySchema = pageQuerySchema.extend({ state: z.enum(announcementStates).optional() });
export const managedAnnouncementsResponseSchema = pageSchema(managedAnnouncementSchema);
export const createAnnouncementRequestSchema = managedAnnouncementSchema.pick({ title: true, words: true, audience: true, target: true, isMarketing: true, alsoEmail: true });
export const saveAnnouncementRequestSchema = createAnnouncementRequestSchema.extend({ version: versionSchema });
/** `POST /managed-announcements/{id}/actions`. `sendAt` only for `schedule`. A withdrawn one disappears for everyone; an email cannot be taken back. */
export const announcementActionRequestSchema = z
  .strictObject({ action: z.enum(["send", "schedule", "withdraw"]), version: versionSchema, sendAt: moment.nullable() })
  .refine(({ action, sendAt }) => (action === "schedule") === (sendAt !== null), { path: ["sendAt"] });
/** `GET /announcements/{id}?locale=`. For those it was sent to. */
export const announcementSchema = z.strictObject({ id, title: text, words: text, byName: text, at: moment, courseTitle: text.nullable(), target: campaignTargetSchema });
export type Announcement = z.infer<typeof announcementSchema>;
