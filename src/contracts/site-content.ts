import { z } from "zod";
import { locales } from "../i18n/locales";
import { pageQuerySchema, pageSchema } from "./api";
import { artworks, slugSchema, subjectKeySchema, textBlockSchema } from "./catalogue";
import { faqTopics, pageKeys } from "./publishing";

/** The published pages, articles, FAQs, tutors and reviews that any visitor may read, in one language. */

const id = z.uuid();
const text = z.string().min(1);
const body = z.array(textBlockSchema);

/** Every list here takes this. */
export const publicListQuerySchema = pageQuerySchema.extend({ locale: z.enum(locales) });

/** `GET /pages/{key}?locale=`. `NOT_FOUND` until it is published, and the site then leaves out its links. */
export const publicPageSchema = z.strictObject({
  key: z.enum(pageKeys),
  title: text,
  summary: text,
  body,
  /** The number of the published version. For `terms` and `privacy` it is also the version that people accept. */
  version: z.int().min(1),
  updatedAt: z.iso.datetime(),
});
export type PublicPage = z.infer<typeof publicPageSchema>;

/** `GET /pages?locale=`. Which pages exist, for the menus and the footer. */
export const publicPagesResponseSchema = z.strictObject({
  items: z.array(publicPageSchema.pick({ key: true, title: true })),
});

/** `GET /articles`, newest first. */
export const articleSummarySchema = z.strictObject({
  slug: slugSchema,
  title: text,
  summary: text,
  byline: text,
  artwork: z.enum(artworks),
  publishedAt: z.iso.datetime(),
});
export type ArticleSummary = z.infer<typeof articleSummarySchema>;
export const articlesResponseSchema = pageSchema(articleSummarySchema);

/** `GET /articles/{slug}?locale=` */
export const articleSchema = articleSummarySchema.extend({ body, updatedAt: z.iso.datetime() });
export type Article = z.infer<typeof articleSchema>;

/** `GET /faqs`, in the order staff chose. */
export const faqQuerySchema = publicListQuerySchema.extend({ topic: z.enum(faqTopics).optional() });
export const faqSchema = z.strictObject({ id, topic: z.enum(faqTopics), question: text, answer: body });
export type Faq = z.infer<typeof faqSchema>;
export const faqsResponseSchema = pageSchema(faqSchema);

/** `GET /tutors`, in the order staff chose. */
export const tutorSchema = z.strictObject({
  slug: slugSchema,
  name: text,
  headline: text,
  bio: body,
  subjects: z.array(z.strictObject({ key: subjectKeySchema, name: text })),
});
export type Tutor = z.infer<typeof tutorSchema>;
export const tutorsResponseSchema = pageSchema(tutorSchema);

/** `GET /reviews`, in the order staff chose. The page marks the quote with its own language. */
export const reviewSchema = z.strictObject({
  id,
  displayName: text,
  language: z.enum(locales),
  quote: text,
  stars: z.int().min(1).max(5),
  /** Null when there is none, and also while the course is not public. */
  course: z.strictObject({ slug: slugSchema, title: text }).nullable(),
});
export type Review = z.infer<typeof reviewSchema>;
export const reviewsResponseSchema = pageSchema(reviewSchema);
