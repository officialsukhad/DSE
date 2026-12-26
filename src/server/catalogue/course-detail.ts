import "server-only";
import { sql } from "kysely";
import type { CourseDetail } from "../../contracts/catalogue";
import type { CourseDraft } from "../../contracts/publishing";
import type { Locale } from "../../i18n/locales";
import { findBatches, summaryColumns, toSummary, type Reader, type SummaryRow } from "./course-summary";

/** More than any course has before it starts. It only keeps one reply from growing without end. */
const mostBatches = 100;

/** The course page, from a version that is ready to be shown. It holds titles only, never a lesson's content or address. */
export async function buildCourseDetail(
  database: Reader,
  { id, content }: { readonly id: string; readonly content: CourseDraft },
  locale: Locale,
): Promise<CourseDetail> {
  const { rows } = await sql<SummaryRow & { bundledCourses: CourseDetail["bundledCourses"] }>`
    select ${summaryColumns(locale)}, coalesce((
      select jsonb_agg(jsonb_build_object('slug', bundled.slug, 'title', bundled.card -> 'title' ->> ${locale}::text) order by picked.position)
      from jsonb_array_elements_text(c.card -> 'bundledCourses') with ordinality as picked (id, position)
      join app.public_courses bundled on bundled.id = picked.id::uuid
    ), '[]') as bundled_courses
    from (select ${id}::uuid as id, app.course_card(${JSON.stringify(content)}::jsonb) as card) c
  `.execute(database);
  const row = rows[0]!;
  const minutes = content.modules.flatMap(({ lessons }) => lessons.map((lesson) => lesson.minutes));
  const total = minutes.reduce<number>((sum, length) => sum + (length ?? 0), 0);
  return {
    ...toSummary(row, locale),
    description: content.description[locale],
    objectives: content.objectives.map((objective) => objective[locale]),
    modules: content.modules.map(({ id, title, lessons }) => ({
      id,
      title: title[locale],
      lessons: lessons.map((lesson) => ({ id: lesson.id, title: lesson.title[locale], minutes: lesson.minutes })),
    })),
    totalMinutes: total === 0 || minutes.includes(null) ? null : total,
    accessDays: content.accessDays!,
    includes: content.includes,
    faqs: content.faqs.map(({ question, answer }) => ({ question: question[locale], answer: answer[locale] })),
    bundledCourses: row.bundledCourses,
    batches: await findBatches(database, locale, { courseId: id, limit: mostBatches }),
  };
}
