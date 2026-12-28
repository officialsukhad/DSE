import { z } from "zod";
import { locales } from "../i18n/locales";
import { pageQuerySchema, pageSchema } from "./api";

/**
 * Pieces shared by the course, site content and builder requests, and what any visitor may read.
 * The rules are in docs/contracts/s03-publishing.md. Nothing here may ever carry learning content.
 */

/** The web app gives each its wording. Order is the order shown. */
export const courseTypes = [
  "fullSyllabus",
  "chapterStudy",
  "intensiveRevision",
  "crashCourse",
  "examTechniques",
  "questionBank",
  "digitalNotes",
  "mockExamSeries",
  "writingWorkshop",
  "liveWorkshop",
  "essayMarking",
  "bundle",
] as const;
export type CourseType = (typeof courseTypes)[number];

export const forms = ["s4", "s5", "s6", "repeater", "privateCandidate"] as const;
export const courseLanguages = ["english", "chinese"] as const;

/** What a course gives, as a promise in words. The things themselves come in later stages. */
export const courseIncludes = ["videoLessons", "liveClasses", "notes", "tests", "assignments", "marking", "dailyGame"] as const;

/** Names of drawings that are part of the site. Nobody uploads a picture before S05. */
export const artworks = [
  "english",
  "chinese",
  "mathematics",
  "biology",
  "physics",
  "chemistry",
  "economics",
  "geography",
  "history",
  "citizenship",
  "general",
] as const;

/** Part of a public address. The same in both languages, and fixed once first published. */
export const slugSchema = z
  .string()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** The key of a subject, such as `mathematics-m1`. Subjects are records, so a Super admin can rename or hide one. */
export const subjectKeySchema = z
  .string()
  .max(60)
  .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);

const maximumCents = 100_000_00;

/** Whole cents. A course always costs something, so zero is refused everywhere. */
export const priceSchema = z.strictObject({
  amountCents: z.int().min(100).max(maximumCents),
  currency: z.literal("HKD"),
});

/**
 * Text on one line. Control characters and halves of a surrogate pair are refused, because Postgres cannot store them.
 * All text that anyone sends in S03 starts from this.
 */
export const lineSchema = (max: number) => z.string().normalize("NFC").trim().max(max).regex(/^[^\p{Cc}\p{Cs}]*$/u);
const line = (max: number) => lineSchema(max).min(1);

/**
 * Longer text, as plain pieces. There is no HTML, so nothing needs cleaning before it is shown.
 * A link goes to a page of this site or to an https address.
 */
export const textBlockSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("heading"), text: line(200) }),
  z.strictObject({ kind: z.literal("paragraph"), text: line(5000) }),
  z.strictObject({ kind: z.literal("list"), items: z.array(line(1000)).min(1).max(50) }),
  z.strictObject({
    kind: z.literal("link"),
    text: line(200),
    // A second slash, or a backslash, would leave the site.
    href: z.union([
      z.string().max(500).regex(/^\/(?![/\\])[^\s\\\p{Cc}\p{Cs}]*$/u),
      z.url({ protocol: /^https$/ }).max(500).regex(/^[^\s\p{Cc}\p{Cs}]*$/u),
    ]),
  }),
]);
export type TextBlock = z.infer<typeof textBlockSchema>;

/** Public replies hold one language, so every public read says which. */
export const localeQuerySchema = z.object({ locale: z.enum(locales) });

const id = z.uuid();
const text = z.string().min(1);
const subjectNameSchema = z.strictObject({ key: subjectKeySchema, name: text });
const tutorNameSchema = z.strictObject({ slug: slugSchema, name: text });

/**
 * S03 sends only `notOpenYet` and `closed`. The others start with selling, in S04.
 * When something is closed is in docs/contracts/s03-publishing.md.
 */
export const enrolmentStates = ["notOpenYet", "open", "full", "closed"] as const;

/** `GET /subjects?locale=`. Every subject of the site that is not hidden, in its order, also one without a course. */
export const subjectsResponseSchema = z.strictObject({ items: z.array(subjectNameSchema) });
export type SubjectsResponse = z.infer<typeof subjectsResponseSchema>;

/** `GET /catalogue/options?locale=`. What the filters offer: only values that a published course has. */
export const catalogueOptionsSchema = z.strictObject({
  subjects: z.array(
    subjectNameSchema.extend({
      /** Such as 5**. Null until an academic reviewer has approved them. */
      resultLevels: z.array(text).min(1).nullable(),
    }),
  ),
  tutors: z.array(tutorNameSchema),
  examYears: z.array(z.int()),
});
export type CatalogueOptions = z.infer<typeof catalogueOptionsSchema>;

/** Popularity joins these in S04, when there are sales to count. Ties are always settled by the course's identifier. */
export const courseSorts = ["newest", "priceLowest", "priceHighest"] as const;

/** `GET /courses`. Each filter takes one value, and they all have to match. */
export const courseQuerySchema = pageQuerySchema.extend({
  locale: z.enum(locales),
  /** Finds titles, summaries, subjects and tutors in both languages, whatever the locale. */
  q: line(100).optional(),
  subject: subjectKeySchema.optional(),
  type: z.enum(courseTypes).optional(),
  form: z.enum(forms).optional(),
  examYear: z.coerce.number().int().min(2000).max(2100).optional(),
  teachingLanguage: z.enum(courseLanguages).optional(),
  examLanguage: z.enum(courseLanguages).optional(),
  tutor: slugSchema.optional(),
  minCents: z.coerce.number().int().min(0).max(maximumCents).optional(),
  maxCents: z.coerce.number().int().min(0).max(maximumCents).optional(),
  /** `featured` gives only the courses that a Super admin chose for the home page, in that order. It is not in the menu of the catalogue. */
  sort: z.enum([...courseSorts, "featured"]).default("newest"),
});
export type CourseQuery = z.infer<typeof courseQuerySchema>;

export const courseSummarySchema = z.strictObject({
  id,
  slug: slugSchema,
  title: text,
  summary: text,
  type: z.enum(courseTypes),
  subject: subjectNameSchema,
  forms: z.array(z.enum(forms)).min(1),
  /** Null for a course that is not tied to one year. */
  examYear: z.int().nullable(),
  teachingLanguage: z.enum(courseLanguages),
  examLanguage: z.enum(courseLanguages),
  /** Empty while the tutors' profiles are not published. */
  tutors: z.array(tutorNameSchema),
  price: priceSchema,
  artwork: z.enum(artworks),
  lessonCount: z.int().nonnegative(),
  enrolment: z.enum(enrolmentStates),
});
export type CourseSummary = z.infer<typeof courseSummarySchema>;

/** `GET /courses` */
export const coursesResponseSchema = pageSchema(courseSummarySchema);

/** `GET /batches`: soonest first, only those not started. The home page asks for three. */
export const batchSchema = z.strictObject({
  id,
  title: text,
  course: z.strictObject({ slug: slugSchema, title: text }),
  startsAt: z.iso.datetime(),
  enrolmentClosesAt: z.iso.datetime(),
  /** In words, such as "Saturdays, 10:00 to 12:00". */
  timetable: text,
  /** All places in the batch. How many are left is not known before S04, so nothing may claim it. */
  places: z.int().positive(),
  enrolment: z.enum(enrolmentStates),
});
export type Batch = z.infer<typeof batchSchema>;
export const batchQuerySchema = pageQuerySchema.extend({ locale: z.enum(locales) });
export const batchesResponseSchema = pageSchema(batchSchema);

/** `GET /courses/{slug}?locale=`. The outline has titles only, never a lesson's content or address. */
export const courseDetailSchema = courseSummarySchema.extend({
  description: z.array(textBlockSchema),
  objectives: z.array(text),
  modules: z.array(
    z.strictObject({
      id: z.uuid(),
      title: text,
      lessons: z.array(z.strictObject({ id: z.uuid(), title: text, minutes: z.int().positive().nullable() })),
    }),
  ),
  /** Null when some lesson has no length yet, so that a total is never too small. */
  totalMinutes: z.int().positive().nullable(),
  accessDays: z.int().positive(),
  includes: z.array(z.enum(courseIncludes)),
  faqs: z.array(z.strictObject({ question: text, answer: text })),
  /** What a bundle contains. Only published courses are listed. */
  bundledCourses: z.array(z.strictObject({ slug: slugSchema, title: text })),
  batches: z.array(batchSchema),
});
export type CourseDetail = z.infer<typeof courseDetailSchema>;

/** `GET /courses/{slug}/related?locale=`. Same subject first, then same form. Never the course itself. */
export const relatedCoursesResponseSchema = z.strictObject({ items: z.array(courseSummarySchema).max(4) });

/** How many courses the compare page takes. It reads each with `GET /courses/{slug}`. */
export const maximumCompared = 3;

/** `GET /search?locale=&q=`. A few of each. The course list has the rest. */
export const searchQuerySchema = localeQuerySchema.extend({ q: courseQuerySchema.shape.q.unwrap() });
export const searchResponseSchema = z.strictObject({
  courses: z.array(courseSummarySchema).max(5),
  tutors: z.array(tutorNameSchema).max(5),
  articles: z.array(z.strictObject({ slug: slugSchema, title: text })).max(5),
  faqs: z.array(z.strictObject({ id, question: text })).max(5),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

/** The most courses one student can put on each list. One more is an `ACTION_FORBIDDEN`. */
export const maximumSaved = 200;

/** `GET /saved-courses`. Which hearts are filled. Only ever the signed-in student's own. */
export const savedCoursesResponseSchema = z.strictObject({
  wishlist: z.array(id).max(maximumSaved),
  waitlist: z.array(id).max(maximumSaved),
});

/** `GET /wishlist?locale=`. Last saved first. A withdrawn course is left out, and returns if it is published again. */
export const wishlistQuerySchema = batchQuerySchema;
export const wishlistResponseSchema = coursesResponseSchema;
