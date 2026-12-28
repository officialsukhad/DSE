"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { studentLessonSchema, type StudentLesson } from "../../contracts/learning";
import { linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { AskAi } from "../assistant/ask-ai";
import commerce from "../commerce/commerce.module.css";
import { Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { SendFeedback } from "../feedback/send-feedback";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { Bookmark } from "./bookmark";
import styles from "./learning.module.css";
import { LessonNotes } from "./lesson-notes";
import { LessonVideo } from "./lesson-video";
import { studentCoursePath } from "./student-course-page";
import { StartTest } from "./start-test";
import { StudentFrame } from "./student-frame";
import { useNotes } from "./use-notes";

type LessonPageProps = { courseId: string; lessonId: string };

/** P08b. One lesson: its video, notes, tests and tasks. */
export function LessonPage(props: LessonPageProps) {
  const locale = useLocale();
  return <LessonLoader key={`${props.lessonId} ${locale}`} {...props} />;
}

function LessonLoader({ courseId, lessonId }: LessonPageProps) {
  const t = useTranslations();
  const locale = useLocale();
  const path = `${studentCoursePath(courseId)}/lessons/${encodeURIComponent(lessonId)}` as const;
  const { data, failure, reload, set } = useOwn(withQuery(path, { locale }), studentLessonSchema);
  const course = linkedPagePath(locale, "studentCourse", { courseId });
  return (
    <StudentFrame
      title={data?.title ?? t("study.lesson")}
      isWide
      intro={data && <p className={commerce.note}>{data.moduleTitle}</p>}
      back={{ href: course, label: data?.courseTitle ?? t("study.toCourse") }}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
      gone={{ title: t("study.lessonGone"), message: t("study.goneHelp"), href: course, label: t("study.toCourse") }}
    >
      {data && <Lesson path={path} lesson={data} onChanged={set} />}
    </StudentFrame>
  );
}

type LessonProps = { path: `/${string}`; lesson: StudentLesson; onChanged: (lesson: StudentLesson) => void };

function Lesson({ path, lesson, onChanged }: LessonProps) {
  const t = useTranslations("study");
  const all = useTranslations();
  const locale = useLocale();
  const at = Number(useSearchParams().get("at"));
  const { courseId, video, documents, tests, tasks, previous, next } = lesson;
  const lessonPath = (lessonId: string) => linkedPagePath(locale, "lesson", { courseId, lessonId });
  const list = useNotes(withQuery("/notes", { locale, lessonId: lesson.id }));
  const place = { kind: "lesson" as const, courseId, lessonId: lesson.id, videoId: video?.id ?? null, atSeconds: null };
  const isEmpty = !video && documents.length + tests.length + tasks.length === 0;
  return (
    <>
      {video && (
        <LessonVideo
          path={path}
          video={video}
          next={next && { href: lessonPath(next.id), title: next.title }}
          startAt={Number.isInteger(at) && at > 0 && at < video.durationSeconds ? at : null}
          notes={{ list, place }}
          ask={(atSeconds) => <AskAi place={{ kind: "lesson", courseId, lessonId: lesson.id, atSeconds }} />}
          onProgress={({ watchedPercent, state }) => onChanged({ ...lesson, state, video: { ...video, watchedPercent } })}
        />
      )}
      {isEmpty && <p>{t("emptyLesson")}</p>}
      {!video && !isEmpty && <AskAi place={{ kind: "lesson", courseId, lessonId: lesson.id, atSeconds: null }} />}
      <div className={styles.halves}>
        {documents.length > 0 && (
          <Section title={t("documents")}>
            <ul className={styles.lines}>
              {documents.map(({ id, title, pages, language }) => (
                <li key={id}>
                  <Link href={linkedPagePath(locale, "reader", { documentId: id })}>{title}</Link>
                  <span className={commerce.note}>
                    {t("pages", { count: pages })} · {t(`language.${language}`)}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {tests.length > 0 && (
          <Section title={t("tests")}>
            <ul className={styles.lines}>
              {tests.map(({ id, title, minutes, lastAttemptId }) => (
                <li key={id}>
                  <span>{title}</span>
                  <span className={commerce.note}>{minutes === null ? t("noTimeLimit") : t("timeLimit", { count: minutes })}</span>
                  {lastAttemptId && (
                    <Link href={linkedPagePath(locale, "examResults", { attemptId: lastAttemptId })} aria-label={`${t("lastResult")}: ${title}`}>
                      {t("lastResult")}
                    </Link>
                  )}
                  <StartTest testId={id} title={title} minutes={minutes} {...(lastAttemptId && { label: all("startTest.again") })} />
                </li>
              ))}
            </ul>
          </Section>
        )}
        {tasks.length > 0 && (
          <Section title={t("tasks")}>
            <ul className={styles.lines}>
              {tasks.map(({ id, title, kind, dueAt, isSubmitted }) => (
                <li key={id}>
                  <Link href={linkedPagePath(locale, kind === "essay" ? "writingTask" : "task", { taskId: id })}>{title}</Link>
                  {dueAt && <span className={commerce.note}>{t("due", { time: shownMoment(locale, dueAt) })}</span>}
                  {isSubmitted && <StateBadge look="good">{t("submitted")}</StateBadge>}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
      {!video && (
        <Section title={t("myNotes")}>
          <LessonNotes list={list} place={place} />
        </Section>
      )}
      <Done path={path} lesson={lesson} onChanged={onChanged}>
        <Bookmark
          label={t("save")}
          place={place}
          bookmark={list.notes?.find(({ kind }) => kind === "bookmark")}
          isReady={list.notes !== null}
          onAdded={list.put}
          onRemoved={list.remove}
        />
      </Done>
      <SendFeedback kind="contentMistake" about={{ kind: "lesson", courseId, lessonId: lesson.id }} />
      <nav aria-label={t("otherLessons")} className={styles.between}>
        {previous && (
          <Link href={lessonPath(previous.id)}>
            <span className={commerce.note}>{t("previousLesson")}</span>
            {previous.title}
          </Link>
        )}
        {next && (
          <Link href={lessonPath(next.id)} className={styles.toNext}>
            <span className={commerce.note}>{t("nextLesson")}</span>
            {next.title}
          </Link>
        )}
      </nav>
    </>
  );
}

function Done({ path, lesson, onChanged, children }: LessonProps & { children: ReactNode }) {
  const t = useTranslations("study");
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [said, setSaid] = useState("");
  const isDone = lesson.state === "done";
  const change = async () => {
    setSaid("");
    const result = await send({ method: "PUT", path: `${path}/done`, body: { isDone: !isDone } });
    if (!result?.ok) return;
    onChanged({ ...lesson, state: isDone ? "started" : "done" });
    setSaid(t(isDone ? "markedNotDone" : "markedDone"));
  };
  return (
    <div className={styles.stack}>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div className={commerce.row}>
        <StateBadge look={isDone ? "good" : "wait"}>{t(`state.${lesson.state}`)}</StateBadge>
        <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void change()}>
          {t(isDone ? "markNotDone" : "markDone")}
        </Button>
        {children}
        <Said>{said}</Said>
      </div>
    </div>
  );
}
