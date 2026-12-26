import "server-only";
import { sql } from "kysely";
import type { RefundUsage, StudentHome } from "../../contracts/learning";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import type { Session } from "../identity/session";
import { continueWith, findLessons, isDone, nameLesson, resumeAt, type LessonRow } from "./lessons";

const mostCourses = 3;

/** The student's first page. Every part comes from real records. */
export function readStudentHome(session: Session, locale: Locale): Promise<StudentHome> {
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ firstName: string; unread: number }>`
      select first_name, (select count(*)::integer from app.my_notifications where read_at is null) as unread
      from app.profiles where person_id = ${session.personId}
    `.execute(transaction);
    const lessons = (await findLessons(transaction, null)).filter(({ courseState }) => courseState === "active");
    const { rows: videos } = await sql<{ lessonId: string; resumeAt: number; seconds: number }>`
      select lesson_id, resume_at, seconds from app.my_videos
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
      dueTasks: [],
      openAttempts: [],
      recentResults: [],
      revisionTasks: [],
      cardsDue: 0,
      mistakesOpen: 0,
      unread: rows[0]!.unread,
    };
  });
}

/** What was used since the purchase, for whoever decides about the refund. */
export async function readRefundUsage(session: Session, refundId: string): Promise<RefundUsage> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<{ courses: RefundUsage["courses"] }>`select app.refund_usage(${refundId}) as courses`.execute(transaction),
  );
  return { courses: rows[0]!.courses };
}
