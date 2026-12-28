import "server-only";
import { sql } from "kysely";
import type { RefundUsage, StudentHome } from "../../contracts/learning";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import type { Session } from "../identity/session";
import { endAttempts } from "./attempts";
import { continueWith, findLessons, isDone, nameLesson, resumeAt, type LessonRow } from "./lessons";

const mostCourses = 3;

/** The student's first page. Every part comes from real records. */
export async function readStudentHome(session: Session, locale: Locale): Promise<StudentHome> {
  await endAttempts(session);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ firstName: string; unread: number; cardsDue: number; mistakesOpen: number }>`
      select first_name, (select count(*)::integer from app.my_notifications where read_at is null) as unread,
        (select count(*)::integer from app.my_flashcards where is_due) as cards_due,
        (select count(*)::integer from app.open_mistakes() where not is_resolved) as mistakes_open
      from app.profiles where person_id = ${session.personId}
    `.execute(transaction);
    const lessons = (await findLessons(transaction, null)).filter(({ courseState }) => courseState === "active");
    const { rows: videos } = await sql<{ lessonId: string; resumeAt: number; seconds: number }>`
      select lesson_id, resume_at, seconds from app.my_videos
    `.execute(transaction);
    const { rows: open } = await sql<{ id: string; title: Record<Locale, string>; endsAt: Date | null }>`
      select id, title, ends_at from app.my_attempts where state = 'open' and app.can_open_attempt(id) order by ends_at nulls last, started_at desc limit 3
    `.execute(transaction);
    const { rows: finished } = await sql<{ id: string; title: Record<Locale, string>; marks: number; outOf: number }>`
      select id, title, marks::float8 as marks, out_of from app.my_attempts
      where state <> 'open' and app.can_open_attempt(id) order by submitted_at desc limit 3
    `.execute(transaction);
    const { rows: revisionTasks } = await sql<StudentHome["revisionTasks"][number]>`
      select id, title, due_on from app.my_revision_tasks where not is_done order by rank, id limit 5
    `.execute(transaction);
    // One that is late and can no longer be submitted is left out.
    const { rows: due } = await sql<{ id: string; title: Record<Locale, string>; dueAt: Date }>`
      select id, content -> 'title' as title, due_at from app.open_tasks()
      where versions = 0 and due_at is not null and (due_at > now() or content ->> 'late' <> 'refuse') order by due_at, id limit 5
    `.execute(transaction);
    const lastUse = (course: LessonRow[]) => Math.max(...course.map(({ lastAt }) => lastAt?.getTime() ?? 0));
    const courses = [...new Set(lessons.map(({ courseId }) => courseId))]
      .map((id) => lessons.filter(({ courseId }) => courseId === id))
      // Last used first, then the one that started last.
      .sort((one, other) => lastUse(other) - lastUse(one) || other[0]!.startsAt.getTime() - one[0]!.startsAt.getTime());
    return {
      firstName: rows[0]!.firstName,
      continueWith: courses
        .flatMap((course) => {
          const next = continueWith(course);
          const video = videos.find(({ lessonId }) => lessonId === next?.lessonId);
          if (!next) return [];
          return {
            courseId: next.courseId,
            courseTitle: next.courseTitle[locale],
            lesson: nameLesson(next, locale),
            resumeAt: video ? resumeAt(video.resumeAt, video.seconds) : 0,
            lessonsDone: course.filter(isDone).length,
            lessons: course.length,
          };
        })
        .slice(0, mostCourses),
      dueTasks: due.map(({ id, title, dueAt }) => ({ taskId: id, title: title[locale], dueAt: dueAt.toISOString() })),
      openAttempts: open.map(({ id, title, endsAt }) => ({ attemptId: id, title: title[locale], endsAt: endsAt?.toISOString() ?? null })),
      recentResults: finished.map(({ id, title, marks, outOf }) => ({ attemptId: id, title: title[locale], marks, outOf })),
      revisionTasks,
      cardsDue: rows[0]!.cardsDue,
      mistakesOpen: rows[0]!.mistakesOpen,
      unread: rows[0]!.unread,
    };
  });
}

/** What was used since the purchase, for whoever decides about the refund. */
export async function readRefundUsage(session: Session, refundId: string): Promise<RefundUsage> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<RefundUsage>`select app.refund_usage(${refundId}) as courses, app.refund_places(${refundId}) as "placesTaken", app.refund_deleted_accounts(${refundId}) as "deletedAccounts"`.execute(transaction),
  );
  return rows[0]!;
}
