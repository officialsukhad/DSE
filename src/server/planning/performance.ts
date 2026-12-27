import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  CoursePerformance, CourseStudent, courseStudentsQuerySchema, courseStudentsResponseSchema, Performance, performanceQuerySchema, Period, periodDetailSchema,
  periodsQuerySchema, periodsResponseSchema,
} from "../../contracts/performance";
import type { Locale } from "../../i18n/locales";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { displayName } from "../identity/details";
import type { Session } from "../identity/session";
import { endAttempts } from "../learning/attempts";
import { spanBefore, spanNamed, spanOf, type Span } from "./periods";
import { dayAfter } from "./place";

/** Everything is counted from the student's own records, each time, except a finished week or month. */

type Figures = Omit<Period, "key" | "from" | "to" | "isFinal">;
type Topics = Performance["topics"];
/** Below this share a topic is worth practising next. */
const weak = 70;

async function findToday(transaction: Transaction<PersonTables>): Promise<{ readonly today: string; readonly joined: string }> {
  const { rows } = await sql<{ today: string; joined: string }>`
    select to_char(app.today_in_hong_kong(), 'YYYY-MM-DD') as today, to_char(app.joined_on(), 'YYYY-MM-DD') as joined
  `.execute(transaction);
  return rows[0]!;
}

export async function readPerformance(session: Session, { days, subject, locale }: z.infer<typeof performanceQuerySchema>): Promise<Performance> {
  await endAttempts(session);
  return asSignedIn(session, async (transaction) => {
    const { today } = await findToday(transaction);
    const from = dayAfter(today, 1 - days);
    const { rows } = await sql<{ found: Omit<Performance, "from" | "to" | "asOf" | "days" | "next"> & { openMistakes: number; missed: number }; asOf: Date }>`
      select app.my_performance(${from}::date, ${today}::date, ${subject ?? null}, ${locale}) as found, clock_timestamp() as as_of
    `.execute(transaction);
    const { openMistakes, missed, ...found } = rows[0]!.found;
    return { from, to: today, asOf: rows[0]!.asOf.toISOString(), days, ...found, next: next(found.topics, openMistakes, missed) };
  });
}

/** What was missed comes first, because the plan already gave it a day. */
function next(topics: Topics, openMistakes: number, missed: number): Performance["next"] {
  const weakest = topics.find(({ mastery }) => mastery.state === "ready" && mastery.percent < weak);
  return [
    ...(missed > 0 ? [{ kind: "catchUp" as const, count: missed }] : []),
    ...(weakest ? [{ kind: "practiseTopic" as const, subject: weakest.subject, topic: weakest.topic }] : []),
    ...(openMistakes > 0 ? [{ kind: "openMistakes" as const, count: openMistakes }] : []),
  ];
}

// ---- Weeks and months ----

async function findPeriod(transaction: Transaction<PersonTables>, { key, from, to }: Span): Promise<{ readonly period: Period; readonly topics: Record<Locale, Topics> }> {
  const { rows } = await sql<{ found: { figures: Figures; topics: Record<Locale, Topics>; isFinal: boolean } }>`
    select app.my_period(${key}, ${from}::date, ${to}::date) as found
  `.execute(transaction);
  const { figures, topics, isFinal } = rows[0]!.found;
  return { period: { key, from, to, isFinal, ...figures }, topics };
}

export async function listPeriods(session: Session, { kind, cursor, limit }: z.infer<typeof periodsQuerySchema>): Promise<z.infer<typeof periodsResponseSchema>> {
  const cursors = pageCursors("periods", kind);
  const after = cursors.read(cursor);
  await endAttempts(session);
  return asSignedIn(session, async (transaction) => {
    const { today, joined } = await findToday(transaction);
    const spans: Span[] = [];
    let span = spanOf(kind, today);
    for (; spans.length <= limit && span.to >= joined; span = spanBefore(span)) {
      if (!after || Date.parse(span.from) < after.value) spans.push(span);
    }
    const page = cursors.page(spans, limit, ({ from }) => ({ value: Date.parse(from), id: noId }), (each) => each);
    const items: Period[] = [];
    for (const each of page.items) items.push((await findPeriod(transaction, each)).period);
    return { items, nextCursor: page.nextCursor };
  });
}
const noId = "00000000-0000-4000-8000-000000000000";

export async function readPeriod(session: Session, key: string, locale: Locale): Promise<z.infer<typeof periodDetailSchema>> {
  const span = spanNamed(key);
  if (!span) throw new ApiError("NOT_FOUND");
  await endAttempts(session);
  return asSignedIn(session, async (transaction) => {
    const { today, joined } = await findToday(transaction);
    if (span.from > today || span.to < joined) throw new ApiError("NOT_FOUND");
    const { period, topics } = await findPeriod(transaction, span);
    const earlier = spanBefore(span);
    return { period, before: earlier.to < joined ? null : (await findPeriod(transaction, earlier)).period, topics: topics[locale] };
  });
}

// ---- What a tutor sees ----

type StudentRow = Omit<CourseStudent, "name" | "lastActiveOn" | "accessEndsAt"> & {
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly nameOrder: "firstNameFirst" | "lastNameFirst";
  readonly lastActiveOn: string | null;
  readonly accessEndsAt: Date;
  readonly place: number;
};

export function listCourseStudents(session: Session, courseId: string, { q, sort, cursor, limit }: z.infer<typeof courseStudentsQuerySchema>): Promise<z.infer<typeof courseStudentsResponseSchema>> {
  const cursors = pageCursors("courseStudents", courseId, q, sort);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<StudentRow>`
      select student_id, first_name, last_name, name_order, lessons_done::integer, lessons::integer, accuracy, tasks_submitted::integer, tasks::integer,
        to_char(last_active_on, 'YYYY-MM-DD') as last_active_on, access_ends_at, place::integer
      from app.course_students(${courseId}, ${q ?? null}, ${sort}) where place > ${after?.value ?? 0} order by place limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, studentId }) => ({ value: place, id: studentId }), ({ studentId, firstName, lastName, nameOrder, lessonsDone, lessons, accuracy, tasksSubmitted, tasks, lastActiveOn, accessEndsAt }) => ({
      studentId, name: firstName === null ? "-" : displayName({ firstName, lastName }, nameOrder), lessonsDone, lessons, accuracy, tasksSubmitted, tasks, lastActiveOn,
      accessEndsAt: accessEndsAt.toISOString(),
    }));
  });
}

export const readCoursePerformance = (session: Session, courseId: string, locale: Locale): Promise<CoursePerformance> =>
  asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ found: CoursePerformance }>`select app.course_performance(${courseId}, ${locale}) as found`.execute(transaction);
    return rows[0]!.found;
  });
