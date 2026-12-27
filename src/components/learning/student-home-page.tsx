"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { studentHomeSchema, type StudentHome } from "../../contracts/learning";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { BannerPlace } from "../campaigns/banner-place";
import { shownDay, shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Section } from "../commerce/parts";
import { ThisWeek } from "../figures/period-page";
import { TodaysPlan } from "../planning/todays-plan";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import styles from "./learning.module.css";
import { ProgressBar } from "./progress";
import { momentOf, shownTime } from "./time";

/** P07. What the student can go on with. Every number is counted by the server. */
export function StudentHomePage() {
  const t = useTranslations("home");
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery("/student-home", { locale }), studentHomeSchema);
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame
      title={t("title")}
      intro={data && <p>{t("hello", { name: data.firstName })}</p>}
      isWide
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && <Home home={data} />}
    </PageFrame>
  );
}

function Home({ home }: { home: StudentHome }) {
  const t = useTranslations("home");
  const all = useTranslations();
  const locale = useLocale();
  const { continueWith, dueTasks, openAttempts, recentResults, revisionTasks, cardsDue, mistakesOpen, unread } = home;
  const page = (key: Parameters<typeof destinationPath>[2]) => destinationPath(locale, "student", key);
  const today = [
    cardsDue > 0 && { key: "cards", href: page("flashcards"), text: t("cardsDue", { count: cardsDue }) },
    mistakesOpen > 0 && { key: "mistakes", href: page("mistakeBook"), text: t("mistakesOpen", { count: mistakesOpen }) },
    unread > 0 && { key: "unread", href: page("notifications"), text: t("unread", { count: unread }) },
  ].filter((item) => item !== false);
  return (
    <>
      {openAttempts.length === 0 && <BannerPlace place="studentHome" />}
      {openAttempts.length > 0 && (
        <Section title={t("openAttempts")}>
          <ul className={commerce.list}>
            {openAttempts.map(({ attemptId, title, endsAt }) => (
              <li key={attemptId} className={`${commerce.box} ${commerce.warning}`}>
                <strong>{title}</strong>
                {endsAt && <p>{t("endsAt", { time: shownMoment(locale, endsAt) })}</p>}
                <p>
                  <Link href={linkedPagePath(locale, "exam", { attemptId })} aria-label={`${t("goOnTest")}: ${title}`}>
                    {t("goOnTest")}
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title={t("continue")}>
        {continueWith.length === 0 ? (
          <StateMessage
            kind="empty"
            title={t("nothingToContinue")}
            message={t("nothingToContinueHelp")}
            actions={
              <>
                <Link href={page("myCourses")}>{all("myCourses.title")}</Link>
                <Link href={destinationPath(locale, "public", "courses")}>{t("findCourses")}</Link>
              </>
            }
          />
        ) : (
          <ul className={styles.cards}>
            {continueWith.map(({ courseId, courseTitle, lesson, resumeAt, lessonsDone, lessons }, index) => {
              const done = all("study.lessonsDone", { done: lessonsDone, count: lessons });
              return (
                <li key={courseId} className={commerce.item}>
                  <Link href={linkedPagePath(locale, "studentCourse", { courseId })} className={styles.quietLink}>
                    {courseTitle}
                  </Link>
                  <strong className={styles.cardTitle}>{lesson.title}</strong>
                  <ProgressBar value={lessonsDone} max={lessons} label={done} />
                  <p className={commerce.note}>
                    {done}
                    {resumeAt > 0 && ` · ${all("study.resumesAt", { time: shownTime(resumeAt) })}`}
                  </p>
                  <p>
                    <Link
                      href={linkedPagePath(locale, "lesson", { courseId, lessonId: lesson.id })}
                      aria-label={`${all("study.continue")}: ${lesson.title}`}
                      {...(index === 0 && { className: commerce.action })}
                    >
                      {all("study.continue")}
                    </Link>
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
      <TodaysPlan />
      <ThisWeek />
      <div className={styles.halves}>
        <Section title={t("today")}>
          {today.length + dueTasks.length + revisionTasks.length === 0 ? (
            <p>{t("nothingDue")}</p>
          ) : (
            <ul className={styles.lines}>
              {dueTasks.map(({ taskId, title, dueAt }) => (
                <li key={taskId}>
                  <Link href={linkedPagePath(locale, "task", { taskId })}>{title}</Link>
                  <span className={commerce.note}>{t("due", { time: shownMoment(locale, dueAt) })}</span>
                </li>
              ))}
              {revisionTasks.map(({ id, title, dueOn }) => (
                <li key={id}>
                  <Link href={page("mistakeBook")}>{title}</Link>
                  <span className={commerce.note}>{dueOn ? t("revisionOn", { date: shownDay(locale, momentOf(dueOn)) }) : t("revision")}</span>
                </li>
              ))}
              {today.map(({ key, href, text }) => (
                <li key={key}>
                  <Link href={href}>{text}</Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={t("results")}>
          {recentResults.length === 0 ? (
            <p>{t("noResults")}</p>
          ) : (
            <ul className={styles.lines}>
              {recentResults.map(({ attemptId, title, marks, outOf }) => (
                <li key={attemptId}>
                  <Link href={linkedPagePath(locale, "examResults", { attemptId })}>{title}</Link>
                  <span className={commerce.note}>{all("study.marks", { marks, outOf })}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      <p>
        <Link href={linkedPagePath(locale, "wishlist")}>{all("wishlist.title")}</Link>
      </p>
    </>
  );
}
