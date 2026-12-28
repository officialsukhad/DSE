"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { courseStudentsQuerySchema, coursePerformanceSchema, courseStudentsResponseSchema } from "../../contracts/performance";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { useTypedSearch } from "../catalogue/use-typed-search";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { failureWording } from "../identity/failure-wording";
import { OwnCourse } from "../learning/own-course";
import { ProgressBar } from "../learning/progress";
import { momentOf } from "../learning/time";
import { NeedsPermission } from "../publishing/staff-frame";
import { StateMessage } from "../states/state-message";
import { Chart } from "./chart";
import { Figure, Figures, percentOf } from "./figure";
import { useShare } from "./performance-figures";

const sorts = courseStudentsQuerySchema.shape.sort.unwrap().options;

/** P20a, for a tutor. Only what belongs to one of their own courses, for students who have it now. */
export function CoursePerformancePage() {
  const t = useTranslations("coursePerformance");
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        <OwnCourse>{(courseId) => <CourseFigures key={courseId} courseId={courseId} />}</OwnCourse>
      </PageFrame>
    </NeedsPermission>
  );
}

function CourseFigures({ courseId }: { courseId: string }) {
  const t = useTranslations("coursePerformance");
  const p = useTranslations("performance");
  const all = useTranslations();
  const locale = useLocale();
  const shares = useShare();
  const { data, failure, reload } = useOwn(withQuery(`/managed-courses/${encodeURIComponent(courseId)}/performance`, { locale }), coursePerformanceSchema);
  if (!data) {
    if (!failure) return <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
    return (
      <StateMessage
        kind="error"
        {...failureWording(all, failure)}
        actions={
          <Button variant="outline" onPress={() => void reload()}>
            {all("action.tryAgain")}
          </Button>
        }
      />
    );
  }
  const { asOf, students, activeLast7Days, accuracy, topics, lessons, tests } = data;
  return (
    <>
      <p className={commerce.note}>{p("asOf", { time: shownMoment(locale, asOf) })}</p>
      <Figures>
        <Figure label={t("students")} value={String(students)} notEnough="" source={<Link href={linkedPagePath(locale, "tutorStudents", { courseId })}>{t("openStudents")}</Link>} />
        <Figure label={t("active")} value={String(activeLast7Days)} notEnough="" source={t("activeFrom")} />
        <Figure label={p("figure.accuracy")} value={shares.valueOf(accuracy)} notEnough={p("notEnough")} source={shares.source(accuracy)} />
      </Figures>
      <Section title={p("topics")}>
        {topics.length === 0 ? (
          <p>{t("noTopics")}</p>
        ) : (
          <Chart kind="bar" title={t("topicsChart")} columns={[p("topic"), p("rightAnswers")]} highest={100} points={topics.map(({ topic, mastery }) => ({ id: topic, label: topic, value: percentOf(mastery), shown: shares.whole(mastery) }))} />
        )}
      </Section>
      <Section title={t("lessons")}>
        {lessons.length === 0 ? (
          <p>{t("noLessons")}</p>
        ) : (
          <Chart kind="bar" title={t("lessonsChart")} columns={[t("lesson"), t("finished")]} highest={Math.max(1, students)} points={lessons.map(({ lessonId, title, finished, started }) => ({ id: lessonId, label: title, value: finished, shown: t("finishedOf", { finished, started }) }))} />
        )}
      </Section>
      <Section title={t("tests")}>
        {tests.length === 0 ? (
          <p>{t("noTests")}</p>
        ) : (
          <ul className={commerce.plain}>
            {tests.map(({ testId, title, attempts, average }) => (
              <li key={testId}>{t("test", { title, count: attempts, average: shares.whole(average) })}</li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

/** Chooses the course first. The list itself has an address of its own. */
export function TutorStudentsPage() {
  const t = useTranslations("coursePerformance");
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <PageFrame title={t("studentsTitle")} intro={t("studentsIntro")} isWide>
        <OwnCourse>{(courseId) => <Students key={courseId} courseId={courseId} />}</OwnCourse>
      </PageFrame>
    </NeedsPermission>
  );
}

export function CourseStudentsPage({ courseId }: { courseId: string }) {
  const t = useTranslations("coursePerformance");
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <PageFrame title={t("studentsTitle")} intro={t("studentsIntro")} isWide back={{ href: destinationPath(locale, "tutor", "performance"), label: t("title") }}>
        <Students courseId={courseId} />
      </PageFrame>
    </NeedsPermission>
  );
}

function Students({ courseId }: { courseId: string }) {
  const t = useTranslations("coursePerformance");
  const locale = useLocale();
  const shares = useShare();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<(typeof sorts)[number]>("name");
  const typed = useTypedSearch("", (text) => setSearch(text.length < 2 ? "" : text));
  const path = withQuery(`/managed-courses/${encodeURIComponent(courseId)}/students`, { locale, sort, ...(search && { q: search }) });
  return (
    <>
      <div className={commerce.filters}>
        <TextField type="search" label={t("search")} autoComplete="off" maxLength={100} {...typed.fieldProps} />
        <Select label={t("sort")} placeholder={t("sort")} options={sorts.map((id) => ({ id, label: t(`sorts.${id}`) }))} value={sort} onChange={(id) => setSort(id as typeof sort)} />
      </div>
      <OwnList key={path} path={path} reply={courseStudentsResponseSchema} label={t("studentsTitle")} empty={t(search ? "noMatch" : "noStudents")}>
        {({ studentId, name, lessonsDone, lessons, accuracy, tasksSubmitted, tasks, lastActiveOn, accessEndsAt }) => {
          const done = t("lessonsDone", { done: lessonsDone, count: lessons });
          return (
            <li key={studentId} className={commerce.item}>
              <strong>{name}</strong>
              <ProgressBar value={lessonsDone} max={lessons} label={`${name}: ${done}`} />
              <p>{done}</p>
              <p>{t("accuracyLine", { accuracy: shares.whole(accuracy) })}</p>
              <p>{t("tasksLine", { done: tasksSubmitted, count: tasks })}</p>
              <p className={commerce.note}>
                {lastActiveOn ? t("lastActive", { day: shownDay(locale, momentOf(lastActiveOn)) }) : t("neverActive")} · {t("accessEnds", { day: shownDay(locale, accessEndsAt) })}
              </p>
            </li>
          );
        }}
      </OwnList>
      <p className={commerce.note}>{t("privacy")}</p>
    </>
  );
}
