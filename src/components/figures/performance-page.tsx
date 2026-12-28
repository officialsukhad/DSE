"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { performanceDays, performanceSchema, periodsResponseSchema, type Performance } from "../../contracts/performance";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Section } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { failureWording } from "../identity/failure-wording";
import { ProgressBar } from "../learning/progress";
import { momentOf } from "../learning/time";
import { useStudentSubjects } from "../learning/use-student-subjects";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { Chart } from "./chart";
import { percentOf } from "./figure";
import { PerformanceFigures, useShare } from "./performance-figures";

const everything = "all";

/** P20a. Every figure says what it was counted from, and too little is never shown as zero. */
export function PerformancePage() {
  return useWorkspaceViewer() ? <PerformanceOf /> : null;
}

function PerformanceOf() {
  const t = useTranslations("performance");
  const locale = useLocale();
  const subjects = useStudentSubjects();
  const { values, change } = useFormDraft("performance", { days: "30", subject: everything });
  const subject = values.subject === everything ? undefined : values.subject;
  const path = withQuery("/performance", { locale, days: values.days, subject });
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide>
      <div className={commerce.filters}>
        <Select label={t("time")} placeholder={t("time")} options={performanceDays.map((days) => ({ id: String(days), label: t("lastDays", { count: days }) }))} value={values.days} onChange={(days) => change({ days: String(days) })} />
        {subjects.length > 1 && (
          <Select label={t("subject")} placeholder={t("subject")} options={[{ id: everything, label: t("allSubjects") }, ...subjects]} value={values.subject} onChange={(id) => change({ subject: String(id) })} />
        )}
      </div>
      <Shown key={path} path={path} />
      <Periods kind="week" />
      <Periods kind="month" />
    </PageFrame>
  );
}

function Shown({ path }: { path: `/${string}` }) {
  const t = useTranslations("performance");
  const all = useTranslations();
  const locale = useLocale();
  const { data, failure, reload } = useOwn(path, performanceSchema);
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
  const from = t("range", { from: shownDay(locale, momentOf(data.from)), to: shownDay(locale, momentOf(data.to)) });
  return (
    <>
      <p className={commerce.note}>
        {from} · {t("asOf", { time: shownMoment(locale, data.asOf) })}
      </p>
      <Next next={data.next} />
      <Section title={t("figures")}>
        <PerformanceFigures figures={data} from={t("inThisTime")} />
      </Section>
      <Topics topics={data.topics} />
      <Scores scores={data.scores} />
      <Targets targets={data.targets} />
      <Section title={t("courses")}>
        {data.courses.length === 0 ? (
          <p>{t("noCourses")}</p>
        ) : (
          <ul className={commerce.list}>
            {data.courses.map(({ courseId, title, lessonsDone, lessons }) => {
              const words = all("study.lessonsDone", { done: lessonsDone, count: lessons });
              return (
                <li key={courseId} className={commerce.item}>
                  <Link href={linkedPagePath(locale, "studentCourse", { courseId })}>{title}</Link>
                  <ProgressBar value={lessonsDone} max={lessons} label={words} />
                  <p className={commerce.note}>{words}</p>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}

function Next({ next }: Pick<Performance, "next">) {
  const t = useTranslations("performance");
  const locale = useLocale();
  if (next.length === 0) return null;
  const page = (key: "practice" | "mistakeBook" | "studyPlanner") => destinationPath(locale, "student", key);
  return (
    <Section title={t("next")}>
      <ul className={commerce.plain}>
        {next.map((step) => (
          <li key={step.kind === "practiseTopic" ? `${step.subject} ${step.topic}` : step.kind}>
            {step.kind === "practiseTopic" ? (
              <Link href={page("practice")}>{t("practise", { topic: step.topic })}</Link>
            ) : step.kind === "openMistakes" ? (
              <Link href={page("mistakeBook")}>{t("openMistakes", { count: step.count })}</Link>
            ) : (
              <Link href={page("studyPlanner")}>{t("catchUp", { count: step.count })}</Link>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Topics({ topics }: Pick<Performance, "topics">) {
  const t = useTranslations("performance");
  const shares = useShare();
  return (
    <Section title={t("topics")}>
      {topics.length === 0 ? (
        <p>{t("noTopics")}</p>
      ) : (
        <Chart
          kind="bar"
          title={t("topicsChart")}
          columns={[t("topic"), t("rightAnswers")]}
          highest={100}
          points={topics.map(({ subject, subjectName, topic, mastery }) => ({ id: `${subject} ${topic}`, label: `${subjectName}: ${topic}`, value: percentOf(mastery), shown: shares.whole(mastery) }))}
        />
      )}
    </Section>
  );
}

function Scores({ scores }: Pick<Performance, "scores">) {
  const t = useTranslations("performance");
  const locale = useLocale();
  const { percent } = useShare();
  return (
    <Section title={t("scores")}>
      {scores.length === 0 ? (
        <p>{t("noScores")}</p>
      ) : (
        <Chart
          kind="line"
          title={t("scoresChart")}
          columns={[t("test"), t("result")]}
          highest={100}
          points={scores.map(({ attemptId, title, at, percent: value }) => ({ id: attemptId, label: `${title}, ${shownDay(locale, at)}`, value, shown: percent(value) }))}
        />
      )}
    </Section>
  );
}

function Targets({ targets }: Pick<Performance, "targets">) {
  const t = useTranslations("performance");
  const locale = useLocale();
  const shares = useShare();
  return (
    <Section title={t("targets")}>
      {targets.length === 0 ? (
        <p>
          {t("noTargets")} <Link href={destinationPath(locale, "student", "studyPlanner")}>{t("toPlanner")}</Link>
        </p>
      ) : (
        <>
          <p className={commerce.note}>{t("targetsHelp")}</p>
          <ul className={commerce.plain}>
            {targets.map(({ subject, subjectName, target, accuracy }) => (
              <li key={subject}>{t("target", { subject: subjectName, target, accuracy: shares.whole(accuracy) })}</li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function Periods({ kind }: { kind: "week" | "month" }) {
  const t = useTranslations("performance");
  const locale = useLocale();
  return (
    <Section title={t(`periods.${kind}`)}>
      <OwnList path={withQuery("/performance/periods", { kind })} reply={periodsResponseSchema} label={t(`periods.${kind}`)} empty={<p>{t("noPeriods")}</p>}>
        {({ key, from, to, isFinal }) => (
          <li key={key}>
            <Link href={linkedPagePath(locale, "performancePeriod", { periodKey: key })}>{t("range", { from: shownDay(locale, momentOf(from)), to: shownDay(locale, momentOf(to)) })}</Link> {!isFinal && <span className={commerce.note}>{t("notFinal")}</span>}
          </li>
        )}
      </OwnList>
    </Section>
  );
}
