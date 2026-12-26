import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import { pageKeys, type ContentDraft, type PageKey } from "../../contracts/publishing";
import {
  type Article,
  articleSchema,
  articlesResponseSchema,
  type ArticleSummary,
  type faqQuerySchema,
  faqsResponseSchema,
  type publicListQuerySchema,
  type PublicPage,
  publicPageSchema,
  publicPagesResponseSchema,
  reviewsResponseSchema,
  type Tutor,
  tutorsResponseSchema,
} from "../../contracts/site-content";
import type { Locale } from "../../i18n/locales";
import { cached } from "../cache/cached";
import { asVisitor } from "../database/access";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { subjectName } from "./course-summary";

/** The published pages, articles, FAQs, tutors and reviews that any visitor may read. */

type ListQuery = z.infer<typeof publicListQuerySchema>;

async function findPages(locale: Locale): Promise<z.infer<typeof publicPagesResponseSchema>> {
  const { rows } = await asVisitor((database) =>
    sql<{ key: PageKey; title: string }>`
      select slug as key, content -> 'title' ->> ${locale}::text as title
      from app.public_content where kind = 'pages' order by array_position(${[...pageKeys]}::text[], slug)
    `.execute(database),
  );
  return { items: rows };
}

async function findPage(key: string, locale: Locale): Promise<PublicPage> {
  const { rows } = await asVisitor((database) =>
    sql<{ content: ContentDraft<"pages">; number: number; publicFrom: Date }>`
      select content, number, public_from from app.public_content where kind = 'pages' and slug = ${key}
    `.execute(database),
  );
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  const { content, number, publicFrom } = rows[0];
  return {
    key: content.key,
    title: content.title[locale],
    summary: content.summary[locale],
    body: content.body[locale],
    version: number,
    updatedAt: publicFrom.toISOString(),
  };
}

const articleColumns = (locale: Locale) => sql`
  id, slug, content -> 'title' ->> ${locale}::text as title, content -> 'summary' ->> ${locale}::text as summary,
  content -> 'byline' ->> ${locale}::text as byline, content ->> 'artwork' as artwork, first_public_at
`;
type ArticleRow = Omit<ArticleSummary, "publishedAt"> & { readonly id: string; readonly firstPublicAt: Date };

const toArticle = ({ slug, title, summary, byline, artwork, firstPublicAt }: ArticleRow): ArticleSummary => ({
  slug,
  title,
  summary,
  byline,
  artwork,
  publishedAt: firstPublicAt.toISOString(),
});

async function findArticles({ locale, cursor, limit }: ListQuery): Promise<z.infer<typeof articlesResponseSchema>> {
  const cursors = pageCursors("articles");
  const after = cursors.read(cursor);
  const { rows } = await asVisitor((database) =>
    sql<ArticleRow>`
      select ${articleColumns(locale)} from app.public_content
      where kind = 'articles' and ${after ? sql`(first_public_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by first_public_at desc, id desc
      limit ${limit + 1}
    `.execute(database),
  );
  return cursors.page(rows, limit, ({ firstPublicAt, id }) => ({ value: firstPublicAt.getTime(), id }), toArticle);
}

async function findArticle(slug: string, locale: Locale): Promise<Article> {
  const { rows } = await asVisitor((database) =>
    sql<ArticleRow & { body: Article["body"]; publicFrom: Date }>`
      select ${articleColumns(locale)}, content -> 'body' -> ${locale}::text as body, public_from
      from app.public_content where kind = 'articles' and slug = ${slug}
    `.execute(database),
  );
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return { ...toArticle(rows[0]), body: rows[0].body, updatedAt: rows[0].publicFrom.toISOString() };
}

/** One page of a kind that staff put in order. */
async function listInOrder<Row extends object, Item>(
  kind: "faqs" | "tutors" | "reviews",
  { cursor, limit }: ListQuery,
  columns: ReturnType<typeof sql>,
  toItem: (row: Row & { id: string }) => Item,
  filter: { readonly value?: string; readonly where: ReturnType<typeof sql> } = { where: sql`true` },
) {
  const cursors = pageCursors(kind, filter.value ?? null);
  const after = cursors.read(cursor);
  const { rows } = await asVisitor((database) =>
    sql<Row & { id: string; sortOrder: number }>`
      select items.id, items.sort_order, ${columns}
      from app.public_content items
      where items.kind = ${kind} and ${filter.where}
        and ${after ? sql`(items.sort_order, items.id) > (${after.value}::bigint, ${after.id})` : sql`true`}
      order by items.sort_order, items.id
      limit ${limit + 1}
    `.execute(database),
  );
  return cursors.page(rows, limit, ({ sortOrder, id }) => ({ value: sortOrder, id }), toItem);
}

function findFaqs({ topic, ...query }: z.infer<typeof faqQuerySchema>): Promise<z.infer<typeof faqsResponseSchema>> {
  return listInOrder<{ content: ContentDraft<"faqs"> }, z.infer<typeof faqsResponseSchema>["items"][number]>(
    "faqs",
    query,
    sql`items.content`,
    ({ id, content }) => ({
      id,
      topic: content.topic,
      question: content.question[query.locale],
      answer: content.answer[query.locale],
    }),
    topic && { value: topic, where: sql`items.content ->> 'topic' = ${topic}` },
  );
}

function findTutors(query: ListQuery): Promise<z.infer<typeof tutorsResponseSchema>> {
  const { locale } = query;
  return listInOrder<{ content: ContentDraft<"tutors">; slug: string; subjects: Tutor["subjects"] }, Tutor>(
    "tutors",
    query,
    sql`items.content, items.slug, coalesce((
      select jsonb_agg(jsonb_build_object('key', subjects.key, 'name', ${subjectName(locale)}) order by picked.position)
      from jsonb_array_elements_text(items.content -> 'subjects') with ordinality as picked (key, position)
      join app.public_subjects subjects on subjects.key = picked.key
    ), '[]') as subjects`,
    ({ slug, content, subjects }) => ({
      slug,
      name: content.name[locale],
      headline: content.headline[locale],
      bio: content.bio[locale],
      subjects,
    }),
  );
}

function findReviews(query: ListQuery): Promise<z.infer<typeof reviewsResponseSchema>> {
  type Row = { content: Omit<ContentDraft<"reviews">, "permission">; course: { slug: string; title: string } | null };
  return listInOrder<Row, z.infer<typeof reviewsResponseSchema>["items"][number]>(
    "reviews",
    query,
    sql`items.content, (
      select jsonb_build_object('slug', courses.slug, 'title', courses.card -> 'title' ->> ${query.locale}::text)
      from app.public_courses courses where courses.id = items.course_id
    ) as course`,
    ({ id, content, course }) => ({
      id,
      displayName: content.displayName,
      language: content.language,
      quote: content.quote,
      stars: content.stars,
      course,
    }),
  );
}

export const listPages = cached("pages", publicPagesResponseSchema, findPages);
export const readPage = cached("page", publicPageSchema, findPage);
export const listArticles = cached("articles", articlesResponseSchema, findArticles);
export const readArticle = cached("article", articleSchema, findArticle);
export const listFaqs = cached("faqs", faqsResponseSchema, findFaqs);
export const listTutors = cached("tutors", tutorsResponseSchema, findTutors);
export const listReviews = cached("reviews", reviewsResponseSchema, findReviews);
