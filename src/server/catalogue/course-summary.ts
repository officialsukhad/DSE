import "server-only";
import { sql, type Kysely } from "kysely";
import type { Batch, CourseSummary } from "../../contracts/catalogue";
import type { CourseDraft } from "../../contracts/publishing";
import type { Locale } from "../../i18n/locales";
import { isSelling } from "../commerce/rules";
import type { PersonTables } from "../database/tables";

export type Reader = Kysely<PersonTables>;

/** What `app.course_card` keeps of a course, for a version that is ready to be shown. */
type Card = Omit<CourseDraft, "description" | "modules" | "faqs" | "objectives"> & { readonly lessonCount: number };

export interface SummaryRow {
  readonly id: string;
  readonly card: Card;
  readonly subjectName: string;
  readonly tutors: CourseSummary["tutors"];
  readonly enrolment: CourseSummary["enrolment"];
}

/**
 * The columns behind a course card, for a source called `c` with the columns `id` and `card`. Subjects, tutors and
 * enrolment are joined here, so a list takes one query however many courses it has.
 */
export const summaryColumns = (locale: Locale) => sql`
  c.id, c.card, app.course_enrolment(c.id, ${isSelling()}) as enrolment,
  (
    select ${subjectName(locale)} from app.public_subjects subjects where subjects.key = c.card ->> 'subject'
  ) as subject_name,
  coalesce((
    select jsonb_agg(jsonb_build_object('slug', tutors.slug, 'name', tutors.content -> 'name' ->> ${locale}::text) order by picked.position)
    from jsonb_array_elements_text(c.card -> 'tutors') with ordinality as picked (id, position)
    join app.public_content tutors on tutors.id = picked.id::uuid and tutors.kind = 'tutors'
  ), '[]') as tutors
`;

export const subjectName = (locale: Locale) => (locale === "en" ? sql`subjects.name_en` : sql`subjects.name_zh`);

export function toSummary({ id, card, subjectName, tutors, enrolment }: SummaryRow, locale: Locale): CourseSummary {
  return {
    id,
    // Every version that visitors can see has passed `courseReadySchema`, so its address and price are there.
    slug: card.slug!,
    title: card.title[locale],
    summary: card.summary[locale],
    type: card.type,
    subject: { key: card.subject, name: subjectName },
    forms: card.forms,
    examYear: card.examYear,
    teachingLanguage: card.teachingLanguage,
    examLanguage: card.examLanguage,
    tutors,
    price: card.price!,
    artwork: card.artwork,
    lessonCount: card.lessonCount,
    enrolment,
  };
}

interface BatchRow {
  readonly id: string;
  readonly title: string;
  readonly timetable: string;
  readonly startsAt: Date;
  readonly closesAt: Date;
  readonly places: number;
  readonly enrolment: Batch["enrolment"];
  readonly courseSlug: string;
  readonly courseTitle: string;
}

/** Batches that have not started, soonest first, of all courses or of one. */
export async function findBatches(
  database: Reader,
  locale: Locale,
  { courseId = null, after = null, limit }: { courseId?: string | null; after?: { startsAt: Date; id: string } | null; limit: number },
): Promise<Batch[]> {
  const { rows } = await sql<BatchRow>`
    select batches.id, batches.content -> 'title' ->> ${locale}::text as title, batches.content -> 'timetable' ->> ${locale}::text as timetable,
      batches.starts_at, batches.closes_at, (batches.content ->> 'places')::integer as places,
      app.batch_enrolment(batches.id, batches.closes_at, ${isSelling()}) as enrolment,
      courses.slug as course_slug, courses.card -> 'title' ->> ${locale}::text as course_title
    from app.public_content batches
    join app.public_courses courses on courses.id = batches.course_id
    where batches.kind = 'batches'
      and (${courseId}::uuid is null or batches.course_id = ${courseId})
      and (${after?.id ?? null}::uuid is null or (batches.starts_at, batches.id) > (${after?.startsAt ?? null}, ${after?.id ?? null}))
    order by batches.starts_at, batches.id
    limit ${limit}
  `.execute(database);
  return rows.map(({ courseSlug, courseTitle, startsAt, closesAt, ...batch }) => ({
    ...batch,
    course: { slug: courseSlug, title: courseTitle },
    startsAt: startsAt.toISOString(),
    enrolmentClosesAt: closesAt.toISOString(),
  }));
}
