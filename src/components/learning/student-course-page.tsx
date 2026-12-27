"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { studentCourseSchema, type StudentCourse } from "../../contracts/learning";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownLastDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { StateBadge } from "../commerce/parts";
import { SendFeedback } from "../feedback/send-feedback";
import styles from "./learning.module.css";
import { ProgressBar } from "./progress";
import { StudentFrame } from "./student-frame";

export const studentCoursePath = (courseId: string): `/${string}` => `/my-courses/${encodeURIComponent(courseId)}`;

/** P08a. The outline of a course that the student has. */
export function StudentCoursePage({ courseId }: { courseId: string }) {
  const locale = useLocale();
  return <CourseLoader key={`${courseId} ${locale}`} courseId={courseId} />;
}

function CourseLoader({ courseId }: { courseId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery(studentCoursePath(courseId), { locale }), studentCourseSchema);
  const myCourses = destinationPath(locale, "student", "myCourses");
  return (
    <StudentFrame
      title={data?.title ?? t("myCourses.title")}
      intro={
        data && (
          <p className={commerce.note}>
            {data.state === "upcoming"
              ? t("myCourses.from", { date: shownDay(locale, data.startsAt), date2: shownLastDay(locale, data.endsAt) })
              : t("myCourses.until", { date: shownLastDay(locale, data.endsAt) })}
          </p>
        )
      }
      back={{ href: myCourses, label: t("myCourses.title") }}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
      gone={{ title: t("study.courseGone"), message: t("study.goneHelp"), href: myCourses, label: t("myCourses.title") }}
    >
      {data && <Outline course={data} />}
    </StudentFrame>
  );
}

const looks = { notStarted: undefined, started: "wait", done: "good" } as const;

function Outline({ course: { courseId, state, progress, continueWith, modules } }: { course: StudentCourse }) {
  const t = useTranslations("study");
  const c = useTranslations("course");
  const m = useTranslations("materials");
  const locale = useLocale();
  const isOpen = state === "active";
  const lessonPath = (lessonId: string) => linkedPagePath(locale, "lesson", { courseId, lessonId });
  const done = t("lessonsDone", { done: progress.lessonsDone, count: progress.lessons });
  if (progress.lessons === 0) return <p>{t("noLessons")}</p>;
  return (
    <>
      {isOpen ? (
        <div className={styles.stack}>
          <ProgressBar value={progress.lessonsDone} max={progress.lessons} label={done} />
          <p>
            {done} · {t("watched", { percent: progress.watchedPercent })}
          </p>
          {continueWith ? (
            <p className={commerce.row}>
              <Link href={lessonPath(continueWith.id)} className={commerce.action}>
                {t(progress.lessonsDone === 0 && progress.watchedPercent === 0 ? "startCourse" : "continue")}
              </Link>
              <span>{continueWith.title}</span>
            </p>
          ) : (
            <p>{t("allDone")}</p>
          )}
        </div>
      ) : (
        <p className={commerce.box}>{t("notOpenYet")}</p>
      )}
      {modules.map((module, index) => (
        <section key={module.id} aria-labelledby={`module-${module.id}`} className={commerce.section}>
          <h2 id={`module-${module.id}`}>
            {index + 1}. {module.title}
          </h2>
          <ol className={styles.lessons}>
            {module.lessons.map((lesson) => (
              <li key={lesson.id}>
                <div className={styles.lessonText}>
                  {isOpen ? <Link href={lessonPath(lesson.id)}>{lesson.title}</Link> : <span>{lesson.title}</span>}
                  <span className={commerce.note}>
                    {[lesson.minutes !== null && c("minutes", { count: lesson.minutes }), ...lesson.holds.map((kind) => m(`kind.${kind}`))].filter(Boolean).join(" · ")}
                  </span>
                </div>
                {lesson.state !== "notStarted" && <StateBadge look={looks[lesson.state]}>{t(`state.${lesson.state}`)}</StateBadge>}
              </li>
            ))}
          </ol>
        </section>
      ))}
      {isOpen && <SendFeedback kind="tutorRating" about={{ kind: "course", courseId }} />}
    </>
  );
}
