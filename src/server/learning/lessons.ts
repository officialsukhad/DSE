import "server-only";
import { sql, type Transaction } from "kysely";
import type { StudentCourse, StudentLesson } from "../../contracts/learning";
import type { VideoLanguage } from "../videos/company";
import type { Locale } from "../../i18n/locales";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import type { Session } from "../identity/session";

/** What a student sees of their own courses. The database gives only lessons of courses that are open to them. */
type Words = Readonly<Record<Locale, string>>;
type LessonState = StudentLesson["state"];

export interface LessonRow {
  readonly courseId: string;
  readonly number: number;
  readonly courseTitle: Words;
  readonly courseState: StudentCourse["state"];
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly moduleId: string;
  readonly moduleTitle: Words;
  readonly lessonId: string;
  readonly title: Words;
  readonly minutes: number | null;
  readonly holds: StudentCourse["modules"][number]["lessons"][number]["holds"];
  readonly state: LessonState;
  readonly lastAt: Date | null;
}

interface VideoRow {
  readonly courseId: string;
  readonly lessonId: string;
  readonly id: string;
  readonly title: Words;
  readonly chapters: { readonly atSeconds: number; readonly title: Words }[];
  readonly captions: VideoLanguage[];
  readonly seconds: number;
  readonly resumeAt: number;
  readonly watched: number;
}

/** In order. Without a course, those of all courses. */
export async function findLessons(transaction: Transaction<PersonTables>, courseId: string | null): Promise<LessonRow[]> {
  const { rows } = await sql<LessonRow>`select * from app.my_lessons(${courseId}) order by course_id, place`.execute(transaction);
  return rows;
}

export const isDone = ({ state }: LessonRow) => state === "done";
export const nameLesson = ({ lessonId, title }: LessonRow, locale: Locale) => ({ id: lessonId, title: title[locale] });

/** Rounded down, so that 100 means all of it. */
const percentOf = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.floor((part * 100) / whole)) : 0);

/** The lesson opened last, or the next one after it that is not done. Null when all are done. */
export function continueWith(lessons: readonly LessonRow[]): LessonRow | null {
  const latest = lessons.reduce((found, { lastAt }, index) => (lastAt && lastAt > (lessons[found]?.lastAt ?? 0) ? index : found), -1);
  const from = Math.max(latest, 0);
  return [...lessons.slice(from), ...lessons.slice(0, from)].find((lesson) => !isDone(lesson)) ?? null;
}

export function readStudentCourse(session: Session, courseId: string, locale: Locale): Promise<StudentCourse> {
  return asSignedIn(session, async (transaction) => {
    const lessons = await findLessons(transaction, courseId);
    const [course] = lessons;
    if (!course) throw new ApiError("NOT_FOUND");
    const { rows: videos } = await sql<{ seconds: number; watched: number }>`
      select distinct id, seconds, watched from app.my_videos where course_id = ${courseId}
    `.execute(transaction);
    const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
    const next = course.courseState === "active" ? continueWith(lessons) : null;
    const modules = [...new Set(lessons.map(({ moduleId }) => moduleId))].map((id) => {
      const own = lessons.filter(({ moduleId }) => moduleId === id);
      return {
        id,
        title: own[0]!.moduleTitle[locale],
        lessons: own.map((lesson) => ({ ...nameLesson(lesson, locale), minutes: lesson.minutes, state: lesson.state, holds: lesson.holds })),
      };
    });
    return {
      courseId,
      title: course.courseTitle[locale],
      number: course.number,
      state: course.courseState,
      startsAt: course.startsAt.toISOString(),
      endsAt: course.endsAt.toISOString(),
      progress: {
        lessonsDone: lessons.filter(isDone).length,
        lessons: lessons.length,
        watchedPercent: percentOf(sum(videos.map(({ watched }) => watched)), sum(videos.map(({ seconds }) => seconds))),
      },
      continueWith: next && nameLesson(next, locale),
      modules,
    };
  });
}

/** Opens a lesson, which is remembered. Its video, documents, tests and tasks are only named here. */
export function readStudentLesson(session: Session, courseId: string, lessonId: string, locale: Locale): Promise<StudentLesson> {
  return asSignedIn(session, async (transaction) => {
    await sql`select app.open_lesson(${courseId}, ${lessonId})`.execute(transaction);
    const lessons = await findLessons(transaction, courseId);
    const place = lessons.findIndex((lesson) => lesson.lessonId === lessonId);
    const lesson = lessons[place]!;
    const { rows: videos } = await sql<VideoRow>`
      select * from app.my_videos where course_id = ${courseId} and lesson_id = ${lessonId}
    `.execute(transaction);
    const { rows: documents } = await sql<Omit<StudentLesson["documents"][number], "title"> & { title: Words }>`
      select id, number, title, pages, language from app.my_lesson_documents
      where course_id = ${courseId} and lesson_id = ${lessonId} order by position
    `.execute(transaction);
    const { rows: tests } = await sql<Omit<StudentLesson["tests"][number], "title"> & { title: Words }>`
      select id, title, minutes, last_attempt_id from app.my_lesson_tests
      where course_id = ${courseId} and lesson_id = ${lessonId} order by position
    `.execute(transaction);
    const { rows: tasks } = await sql<Omit<StudentLesson["tasks"][number], "title" | "dueAt"> & { title: Words; dueAt: Date | null }>`
      select id, title, kind, due_at, is_submitted from app.my_lesson_tasks
      where course_id = ${courseId} and lesson_id = ${lessonId} order by position
    `.execute(transaction);
    const [video] = videos;
    const [previous, next] = [lessons[place - 1], lessons[place + 1]];
    return {
      courseId,
      courseTitle: lesson.courseTitle[locale],
      number: lesson.number,
      moduleTitle: lesson.moduleTitle[locale],
      id: lessonId,
      title: lesson.title[locale],
      state: lesson.state,
      video: video
        ? {
            id: video.id,
            title: video.title[locale],
            durationSeconds: video.seconds,
            chapters: video.chapters.map(({ atSeconds, title }) => ({ atSeconds, title: title[locale] })),
            captions: video.captions,
            resumeAt: resumeAt(video.resumeAt, video.seconds),
            watchedPercent: percentOf(video.watched, video.seconds),
          }
        : null,
      documents: documents.map((document) => ({ ...document, title: document.title[locale] })),
      tests: tests.map((test) => ({ ...test, title: test.title[locale] })),
      tasks: tasks.map((task) => ({ ...task, title: task.title[locale], dueAt: task.dueAt?.toISOString() ?? null })),
      previous: previous ? nameLesson(previous, locale) : null,
      next: next ? nameLesson(next, locale) : null,
    };
  });
}

/** Someone who saw the end starts from the beginning again. */
export const resumeAt = (place: number, seconds: number) => (place >= seconds - 1 ? 0 : place);

export async function markLesson(session: Session, courseId: string, lessonId: string, done: boolean): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.mark_lesson(${courseId}, ${lessonId}, ${done})`.execute(transaction));
}
