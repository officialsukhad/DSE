import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import {
  artworks,
  courseIncludes,
  courseLanguages,
  courseTypes,
  forms,
  lineSchema,
  priceSchema,
  slugSchema,
  subjectKeySchema,
  textBlockSchema,
} from "./catalogue";
import { materialsSchema } from "./materials";

/** What staff write, send for approval and publish. The rules are in docs/contracts/s03-publishing.md. */


/** Text in both languages. A draft may leave either empty. */
const draftText = (max: number) => z.strictObject({ en: lineSchema(max), "zh-HK": lineSchema(max) });
const readyText = (max: number) => z.strictObject({ en: lineSchema(max).min(1), "zh-HK": lineSchema(max).min(1) });
const draftBlocks = z.strictObject({
  en: z.array(textBlockSchema).max(100),
  "zh-HK": z.array(textBlockSchema).max(100),
});
const readyBlocks = z.strictObject({
  en: z.array(textBlockSchema).min(1).max(100),
  "zh-HK": z.array(textBlockSchema).min(1).max(100),
});

/** Goes up with every change. An older one than the server's is a `CONFLICT`. */
const versionSchema = z.int().positive();
/** The number of a version of the content, starting at 1. */
const numberSchema = z.int().positive();
/** The only text here that may have line breaks. */
const reasonSchema = z.string().normalize("NFC").trim().min(1).max(1000).regex(/^(?:[^\p{Cc}\p{Cs}]|\n)*$/u);
/** Null means now. A time in the past counts as now. */
const publishAtSchema = z.iso.datetime().nullable();
const id = z.uuid();

const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;

// ---- Courses ----

const minutesSchema = z.int().min(1).max(600).nullable();

/** The page makes these identifiers. They stay the same when a title or the order changes, because progress will use them. */
const lessonSchema = z.strictObject({
  id: z.uuid(),
  title: draftText(200),
  minutes: minutesSchema,
  /** What the lesson holds, in the order shown. Missing means nothing yet, as in every version saved before S05. Never in a public reply. */
  materials: materialsSchema.optional(),
});
const moduleSchema = z.strictObject({
  id: z.uuid(),
  title: draftText(200),
  lessons: z.array(lessonSchema).max(200),
});

/** What a tutor saves. It may be unfinished, but never the wrong shape. The order of a list is the order shown. */
export const courseDraftSchema = z.strictObject({
  slug: slugSchema.nullable(),
  title: draftText(150),
  summary: draftText(300),
  description: draftBlocks,
  type: z.enum(courseTypes),
  subject: subjectKeySchema,
  forms: z.array(z.enum(forms)).refine(noRepeats),
  examYear: z.int().min(2000).max(2100).nullable(),
  teachingLanguage: z.enum(courseLanguages),
  examLanguage: z.enum(courseLanguages),
  /** Identifiers of tutor profiles. */
  tutors: z.array(id).max(10).refine(noRepeats),
  /** What the tutor proposes. Approving the course approves it. */
  price: priceSchema.nullable(),
  accessDays: z.int().min(1).max(1825).nullable(),
  artwork: z.enum(artworks),
  includes: z.array(z.enum(courseIncludes)).refine(noRepeats),
  objectives: z.array(draftText(300)).max(20),
  modules: z
    .array(moduleSchema)
    .max(100)
    .refine((modules) => noRepeats(modules.flatMap((module) => [module.id, ...module.lessons.map((lesson) => lesson.id)])), {
      error: "must not repeat an identifier",
    }),
  faqs: z.array(z.strictObject({ question: draftText(300), answer: draftText(2000) })).max(30),
  /** Identifiers of courses. Only for a bundle. */
  bundledCourses: z.array(id).max(20).refine(noRepeats),
});
export type CourseDraft = z.infer<typeof courseDraftSchema>;

/** What `submit` needs. The server checks it, and the page uses it to list what is missing. */
export const courseReadySchema = courseDraftSchema
  .extend({
    slug: slugSchema,
    title: readyText(150),
    summary: readyText(300),
    description: readyBlocks,
    forms: courseDraftSchema.shape.forms.min(1),
    price: priceSchema,
    accessDays: z.int().min(1).max(1825),
    objectives: z.array(readyText(300)).min(1).max(20),
    modules: z
      .array(
        moduleSchema.extend({
          title: readyText(200),
          lessons: z.array(lessonSchema.extend({ title: readyText(200) })).min(1).max(200),
        }),
      )
      .max(100),
    faqs: z.array(z.strictObject({ question: readyText(300), answer: readyText(2000) })).max(30),
  })
  .refine(({ type, modules }) => type === "bundle" || modules.length > 0, { path: ["modules"] })
  .refine(({ type, bundledCourses }) => (type === "bundle" ? bundledCourses.length > 1 : bundledCourses.length === 0), {
    path: ["bundledCourses"],
  });

/** The version being worked on. `scheduled` is approved, with a time still to come. */
export const workingStates = ["draft", "inReview", "returned", "approved", "scheduled"] as const;
/** The version that visitors see, or saw until it was withdrawn. */
export const liveStates = ["published", "withdrawn"] as const;

const workingSchema = z
  .strictObject({ number: numberSchema, state: z.enum(workingStates), publishAt: z.iso.datetime().nullable() })
  .refine(({ state, publishAt }) => (state === "scheduled") === (publishAt !== null), { path: ["publishAt"] });
const liveSchema = z.strictObject({ number: numberSchema, state: z.enum(liveStates), since: z.iso.datetime() });

const courseStatusSchema = z.strictObject({
  id,
  version: versionSchema,
  /** Null when nothing has changed since the last publication. */
  working: workingSchema.nullable(),
  /** Null until first published. It stays published while a newer version is written and reviewed. */
  live: liveSchema.nullable(),
  archived: z.boolean(),
  updatedAt: z.iso.datetime(),
});

/** Everything that can be done to a course besides saving its draft. The server says which are possible now. */
export const courseActions = [
  "submit",
  "takeBack",
  "approve",
  "return",
  "publish",
  "withdraw",
  "archive",
  "unarchive",
] as const;
export type CourseAction = (typeof courseActions)[number];

/** `GET /managed-courses`. `own` needs `course.edit`, and `all` needs `course.approve`. */
export const managedCoursesQuerySchema = pageQuerySchema.extend({
  view: z.enum(["own", "all"]),
  working: z.enum(workingStates).optional(),
  live: z.enum(liveStates).optional(),
  archived: z.stringbool().default(false),
});

export const managedCourseSummarySchema = courseStatusSchema.extend({
  title: draftText(150),
  type: z.enum(courseTypes),
  subject: subjectKeySchema,
  ownerName: z.string().min(1).nullable(),
});
export type ManagedCourseSummary = z.infer<typeof managedCourseSummarySchema>;
export const managedCoursesResponseSchema = pageSchema(managedCourseSummarySchema);

/** The reply to every request about one course, so the page never has to guess what changed. */
export const managedCourseSchema = courseStatusSchema.extend({
  ownerName: z.string().min(1).nullable(),
  /** The working version, or the live one when there is none. */
  content: courseDraftSchema,
  /** For an approver to compare with. Null when it is the same as `content`, or nothing is live. */
  liveContent: courseDraftSchema.nullable(),
  /** The address cannot change after the first publication. */
  slugFixed: z.boolean(),
  /** For a bundle: its courses that are not public now. While there are any, visitors do not see the bundle. */
  missingCourses: z.array(id),
  /** For this person, now. It decides which buttons show. The server checks again. */
  canEdit: z.boolean(),
  actions: z.array(z.enum(courseActions)),
  /** Newest first, the last 50. */
  history: z
    .array(
      z.strictObject({
        at: z.iso.datetime(),
        action: z.enum(courseActions),
        number: numberSchema,
        byName: z.string().min(1).nullable(),
        /** Comments on a returned course, or the reason for a withdrawal. */
        note: z.string().min(1).nullable(),
      }),
    )
    .max(50),
});
export type ManagedCourse = z.infer<typeof managedCourseSchema>;

/** `POST /managed-courses`. The rest of the draft starts empty. */
export const createCourseRequestSchema = z.strictObject({
  title: draftText(150).refine((title) => title.en !== "" || title["zh-HK"] !== ""),
  type: z.enum(courseTypes),
  subject: subjectKeySchema,
});

/** `PUT /managed-courses/{id}/draft` */
export const saveCourseRequestSchema = z.strictObject({ version: versionSchema, content: courseDraftSchema });

/** `POST /managed-courses/{id}/actions` */
export const courseActionRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["submit", "takeBack", "approve", "archive", "unarchive"]), version: versionSchema }),
  z.strictObject({ action: z.literal("return"), version: versionSchema, note: reasonSchema }),
  z.strictObject({ action: z.literal("publish"), version: versionSchema, publishAt: publishAtSchema }),
  z.strictObject({ action: z.literal("withdraw"), version: versionSchema, note: reasonSchema }),
]);
export type CourseActionRequest = z.infer<typeof courseActionRequestSchema>;

// ---- Subjects ----

const resultLevelsSchema = z.array(lineSchema(30).min(1)).min(1).max(12).refine(noRepeats);

/** `GET /admin/subjects`, in the order shown. */
export const managedSubjectSchema = z.strictObject({
  key: subjectKeySchema,
  version: versionSchema,
  name: readyText(100),
  resultLevels: resultLevelsSchema,
  /** Visitors see the levels only once this is true. */
  levelsReviewed: z.boolean(),
  /** A hidden subject cannot be picked for a course or a filter. Its published courses stay. */
  hidden: z.boolean(),
  order: z.int().nonnegative(),
});
export type ManagedSubject = z.infer<typeof managedSubjectSchema>;
export const managedSubjectsResponseSchema = z.strictObject({ items: z.array(managedSubjectSchema) });

/** `PUT /admin/subjects/{key}`. The reply is the saved subject. */
export const saveSubjectRequestSchema = managedSubjectSchema.omit({ key: true });

// ---- Site content ----

/** Fixed pages. Nobody can add one, because each has its own address. `home` and `announcement` are parts of the home page. */
export const pageKeys = ["home", "announcement", "about", "contact", "terms", "privacy", "refunds", "community"] as const;
export type PageKey = (typeof pageKeys)[number];
export const faqTopics = ["courses", "payments", "account", "learning"] as const;

const textSchemas = { draft: { text: draftText, blocks: draftBlocks }, ready: { text: readyText, blocks: readyBlocks } };

/** One set of fields for a draft and for publishing. They differ only in what may be empty. */
function contentSchemas({ text, blocks }: (typeof textSchemas)[keyof typeof textSchemas]) {
  const strict = text === readyText;
  const slug = strict ? slugSchema : slugSchema.nullable();
  const time = strict ? z.iso.datetime() : z.iso.datetime().nullable();
  return {
    pages: z.strictObject({
      key: z.enum(pageKeys),
      title: text(150),
      summary: text(500),
      /** The two parts of the home page have none. */
      body: draftBlocks,
    }),
    articles: z.strictObject({
      slug,
      title: text(150),
      summary: text(300),
      byline: text(100),
      artwork: z.enum(artworks),
      body: blocks,
    }),
    faqs: z.strictObject({ topic: z.enum(faqTopics), question: text(300), answer: blocks }),
    tutors: z.strictObject({
      slug,
      name: text(100),
      headline: text(200),
      bio: blocks,
      subjects: z.array(subjectKeySchema).max(12).refine(noRepeats),
    }),
    batches: z.strictObject({
      courseId: strict ? id : id.nullable(),
      title: text(150),
      timetable: text(200),
      startsAt: time,
      enrolmentClosesAt: time,
      places: strict ? z.int().min(1).max(1000) : z.int().min(1).max(1000).nullable(),
    }),
    reviews: z.strictObject({
      /** As the person agreed to be named. */
      displayName: lineSchema(100).min(strict ? 1 : 0),
      /** Kept in the language it was written in, never translated. */
      language: z.enum(["en", "zh-HK"]),
      quote: lineSchema(1000).min(strict ? 1 : 0),
      stars: z.int().min(1).max(5),
      courseId: id.nullable(),
      /** How and when the person gave permission. For staff only: no public reply may hold it. */
      permission: lineSchema(500).min(strict ? 1 : 0),
    }),
  };
}

export const contentDraftSchemas = contentSchemas(textSchemas.draft);
/** What publishing needs. The server also checks that a batch closes no later than it starts, and that a page has its body. */
export const contentReadySchemas = contentSchemas(textSchemas.ready);

/** Only a Super admin may publish these, with `policy.publish`. */
export const legalPageKeys = ["terms", "privacy", "refunds", "community"] as const satisfies readonly PageKey[];

/** Also the part of the address in `/site-content/{kind}`. */
export const contentKinds = ["pages", "articles", "faqs", "tutors", "batches", "reviews"] as const;
export type ContentKind = (typeof contentKinds)[number];
export type ContentDraft<Kind extends ContentKind> = z.infer<(typeof contentDraftSchemas)[Kind]>;

export const contentActions = ["publish", "withdraw", "restore", "archive", "unarchive"] as const;

const itemStatusShape = {
  id,
  version: versionSchema,
  /** Site content has no approval, so it is only ever a draft or waiting for its time. */
  working: workingSchema.refine((working) => working.state === "draft" || working.state === "scheduled").nullable(),
  live: liveSchema.nullable(),
  archived: z.boolean(),
  updatedAt: z.iso.datetime(),
  canEdit: z.boolean(),
  actions: z.array(z.enum(contentActions)),
};

/** What every kind is called in a list: its title, name or question. A review has the same name in both languages. */
const itemTitleSchema = draftText(300);

/** One item in a list. It has no text, because a page of long articles would be many megabytes. */
export const contentSummarySchema = z.strictObject({
  ...itemStatusShape,
  title: itemTitleSchema,
  /** Which fixed page it is. Null for every other kind. */
  pageKey: z.enum(pageKeys).nullable(),
});
export type ContentSummary = z.infer<typeof contentSummarySchema>;

/** The reply about one item. */
export function contentItemSchema<Kind extends ContentKind>(kind: Kind) {
  return z.strictObject({
    ...itemStatusShape,
    /** The address of an article or a tutor cannot change after the first publication. False for the other kinds. */
    slugFixed: z.boolean(),
    content: contentDraftSchemas[kind],
  });
}
export type ContentItem<Kind extends ContentKind> = Omit<z.infer<ReturnType<typeof contentItemSchema<Kind>>>, "content"> & {
  content: ContentDraft<Kind>;
};

/** `GET /site-content/{kind}`, with `contentListSchema`. In the order set for tutors, FAQs and reviews, by start for batches, else newest first. */
export const contentQuerySchema = pageQuerySchema.extend({
  working: z.enum(["draft", "scheduled"]).optional(),
  live: z.enum(liveStates).optional(),
  archived: z.stringbool().default(false),
});
export const contentListSchema = pageSchema(contentSummarySchema);

/** `POST /site-content/{kind}`, for every kind but pages. */
export const createContentRequestSchema = <Kind extends ContentKind>(kind: Kind) =>
  z.strictObject({ content: contentDraftSchemas[kind] });

/** `PUT /site-content/{kind}/{id}/draft` */
export const saveContentRequestSchema = <Kind extends ContentKind>(kind: Kind) =>
  z.strictObject({ version: versionSchema, content: contentDraftSchemas[kind] });

/** `POST /site-content/{kind}/{id}/actions`. `restore` copies an earlier version into a new draft. It publishes nothing. */
export const contentActionRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("publish"), version: versionSchema, publishAt: publishAtSchema }),
  z.strictObject({ action: z.literal("withdraw"), version: versionSchema, note: reasonSchema }),
  z.strictObject({ action: z.literal("restore"), version: versionSchema, number: numberSchema }),
  z.strictObject({ action: z.enum(["archive", "unarchive"]), version: versionSchema }),
]);

/** `GET /site-content/{kind}/{id}/history`. Every version that was ever published, newest first. `restore` brings its text back. */
export const contentHistoryResponseSchema = pageSchema(
  z.strictObject({
    number: numberSchema,
    publishedAt: z.iso.datetime(),
    byName: z.string().min(1).nullable(),
    title: itemTitleSchema,
  }),
);

/** The kinds whose order staff choose. */
export const orderedKinds = ["faqs", "tutors", "reviews"] as const satisfies readonly ContentKind[];

const orderSchema = z.array(id).max(500).refine(noRepeats);

/**
 * `PUT /site-content/{kind}/order`. Every item that is not archived, once.
 * `from` is the order last read. If it is not the order now, the reply is a `CONFLICT`.
 */
export const contentOrderRequestSchema = z
  .strictObject({ from: orderSchema, to: orderSchema })
  .refine(({ from, to }) => from.length === to.length && from.every((item) => to.includes(item)), { path: ["to"] });
