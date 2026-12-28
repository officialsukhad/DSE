import "server-only";
import { sql, type RawBuilder } from "kysely";
import type { z } from "zod";
import {
  batchesResponseSchema,
  type batchQuerySchema,
  type CatalogueOptions,
  catalogueOptionsSchema,
  type CourseDetail,
  courseDetailSchema,
  type CourseQuery,
  coursesResponseSchema,
  relatedCoursesResponseSchema,
  type SubjectsResponse,
  subjectsResponseSchema,
} from "../../contracts/catalogue";
import type { CourseDraft } from "../../contracts/publishing";
import type { Locale } from "../../i18n/locales";
import { cached } from "../cache/cached";
import { asVisitor } from "../database/access";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { buildCourseDetail } from "./course-detail";
import { findBatches, subjectName, summaryColumns, toSummary, type SummaryRow } from "./course-summary";

/** What any visitor may read about courses. The views in the database show only what is public now. */

const orders = {
  newest: { column: sql`c.first_public_at`, direction: sql`desc`, isAfter: sql`<` },
  priceLowest: { column: sql`c.price_cents`, direction: sql`asc`, isAfter: sql`>` },
  featured: { column: sql`app.featured_place(c.id)`, direction: sql`asc`, isAfter: sql`>` },
  priceHighest: { column: sql`c.price_cents`, direction: sql`desc`, isAfter: sql`<` },
} as const;

/** The parts of what someone typed. All have to match, in any order. */
export const wordsOf = (typed: string): string[] => [...new Set(typed.split(/\s+/u))].filter(Boolean);

/** Finds parts of words, so it works for Chinese, which has no spaces. Nothing typed acts as a wildcard. */
export const matchesWords = (words: readonly string[]) => sql<boolean>`
  not exists (
    select from unnest(${words}::text[]) word
    where position(app.folded(word) in c.search_text) = 0
      and not exists (
        select from app.public_subjects subjects
        where subjects.key = c.subject_key and position(app.folded(word) in app.folded(subjects.name_en || ' ' || subjects.name_zh)) > 0
      )
      and not exists (
        select from app.public_content tutors
        where tutors.kind = 'tutors' and tutors.id = any (c.tutor_ids)
          and position(app.folded(word) in app.folded((tutors.content -> 'name' ->> 'en') || ' ' || (tutors.content -> 'name' ->> 'zh-HK'))) > 0
      )
  )
`;

async function findCourses(query: CourseQuery): Promise<z.infer<typeof coursesResponseSchema>> {
  const { locale, cursor, limit, sort, q, ...filters } = query;
  // The language is not a filter, so changing it keeps the place in the list.
  const cursors = pageCursors("courses", sort, q ?? null, Object.entries(filters).sort());
  const after = cursors.read(cursor);
  const { column, direction, isAfter } = orders[sort];
  const conditions: RawBuilder<unknown>[] = [];
  if (sort === "featured") conditions.push(sql`${column} is not null`);
  if (q !== undefined) conditions.push(matchesWords(wordsOf(q)));
  if (filters.subject !== undefined) conditions.push(sql`c.subject_key = ${filters.subject}`);
  if (filters.type !== undefined) conditions.push(sql`c.type = ${filters.type}`);
  if (filters.form !== undefined) conditions.push(sql`${filters.form} = any (c.forms)`);
  if (filters.examYear !== undefined) conditions.push(sql`c.exam_year = ${filters.examYear}`);
  if (filters.teachingLanguage !== undefined) conditions.push(sql`c.teaching_language = ${filters.teachingLanguage}`);
  if (filters.examLanguage !== undefined) conditions.push(sql`c.exam_language = ${filters.examLanguage}`);
  if (filters.minCents !== undefined) conditions.push(sql`c.price_cents >= ${filters.minCents}`);
  if (filters.maxCents !== undefined) conditions.push(sql`c.price_cents <= ${filters.maxCents}`);
  if (filters.tutor !== undefined) {
    conditions.push(sql`
      exists (
        select from app.public_content tutors
        where tutors.kind = 'tutors' and tutors.slug = ${filters.tutor} and tutors.id = any (c.tutor_ids)
      )
    `);
  }
  if (after) {
    const value = sort === "newest" ? sql`${new Date(after.value)}::timestamptz` : sql`${after.value}::bigint`;
    conditions.push(sql`(${column}, c.id) ${isAfter} (${value}, ${after.id})`);
  }
  const rows = await asVisitor(async (database) => {
    const result = await sql<SummaryRow & { firstPublicAt: Date; place: number | null }>`
      select ${summaryColumns(locale)}, c.first_public_at, ${sort === "featured" ? column : sql`null`} as place
      from app.public_courses c
      where ${conditions.length === 0 ? sql`true` : sql.join(conditions, sql` and `)}
      order by ${column} ${direction}, c.id ${direction}
      limit ${limit + 1}
    `.execute(database);
    return result.rows;
  });
  return cursors.page(
    rows,
    limit,
    ({ id, card, firstPublicAt, place }) => ({ value: place ?? (sort === "newest" ? firstPublicAt.getTime() : card.price!.amountCents), id }),
    (row) => toSummary(row, locale),
  );
}

const cachedCourses = cached("courses", coursesResponseSchema, findCourses);

/** Few people type the same words, so copies of a search would only fill the cache. */
export const listCourses = (query: CourseQuery) => (query.q === undefined ? cachedCourses(query) : findCourses(query));

/** One course by its address. A hidden one is `NOT_FOUND`, exactly like one that never existed. */
export const readCourse = cached("course", courseDetailSchema, (slug: string, locale: Locale): Promise<CourseDetail> =>
  asVisitor(async (database) => {
    const { rows } = await sql<{ id: string; content: CourseDraft }>`
      select id, content from app.public_courses where slug = ${slug}
    `.execute(database);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    return buildCourseDetail(database, rows[0], locale);
  }),
);

/** The same subject first, then the same form, then the newest. */
export const relatedCourses = cached("related", relatedCoursesResponseSchema, (slug: string, locale: Locale) =>
  asVisitor(async (database) => {
    const { rows: found } = await sql<{ id: string; subjectKey: string; forms: string[] }>`
      select id, subject_key, forms from app.public_courses where slug = ${slug}
    `.execute(database);
    const [course] = found;
    if (!course) throw new ApiError("NOT_FOUND");
    const isSameSubject = sql`c.subject_key = ${course.subjectKey}`;
    const hasSameForm = sql`c.forms && ${course.forms}::text[]`;
    const { rows } = await sql<SummaryRow>`
      select ${summaryColumns(locale)}
      from app.public_courses c
      where c.id <> ${course.id} and (${isSameSubject} or ${hasSameForm})
      order by ${isSameSubject} desc, ${hasSameForm} desc, c.first_public_at desc, c.id desc
      limit 4
    `.execute(database);
    return { items: rows.map((row) => toSummary(row, locale)) };
  }),
);

/** Every subject, for forms that ask which one. */
export const listSubjects = cached("subjects", subjectsResponseSchema, (locale: Locale): Promise<SubjectsResponse> =>
  asVisitor(async (database) => {
    const { rows } = await sql<SubjectsResponse["items"][number]>`
      select key, ${subjectName(locale)} as name from app.public_subjects subjects where not hidden order by sort_order, key
    `.execute(database);
    return { items: rows };
  }),
);

/** Only values that a public course has. */
export const catalogueOptions = cached("options", catalogueOptionsSchema, (locale: Locale): Promise<CatalogueOptions> =>
  asVisitor(async (database) => {
    const { rows } = await sql<CatalogueOptions>`
      select
        coalesce((
          select jsonb_agg(jsonb_build_object('key', key, 'name', ${subjectName(locale)}, 'resultLevels', result_levels) order by sort_order, key)
          from app.public_subjects subjects
          where not hidden and exists (select from app.public_courses courses where courses.subject_key = subjects.key)
        ), '[]') as subjects,
        coalesce((
          select jsonb_agg(jsonb_build_object('slug', slug, 'name', content -> 'name' ->> ${locale}::text) order by sort_order, id)
          from app.public_content tutors
          where kind = 'tutors' and exists (select from app.public_courses courses where tutors.id = any (courses.tutor_ids))
        ), '[]') as tutors,
        array(select distinct exam_year from app.public_courses where exam_year is not null order by exam_year) as exam_years
    `.execute(database);
    return rows[0]!;
  }),
);

async function findBatchPage({
  locale,
  cursor,
  limit,
}: z.infer<typeof batchQuerySchema>): Promise<z.infer<typeof batchesResponseSchema>> {
  const cursors = pageCursors("batches");
  const after = cursors.read(cursor);
  const batches = await asVisitor((database) =>
    findBatches(database, locale, { after: after && { startsAt: new Date(after.value), id: after.id }, limit: limit + 1 }),
  );
  return cursors.page(batches, limit, ({ startsAt, id }) => ({ value: Date.parse(startsAt), id }), (batch) => batch);
}

export const listBatches = cached("batches", batchesResponseSchema, findBatchPage);
