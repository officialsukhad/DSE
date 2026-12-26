"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { tasksResponseSchema, writtenWorksResponseSchema, type StudentTaskSummary, type taskKinds, type WrittenWorkSummary } from "../../contracts/marking";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { shownDay, shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Section, StateBadge } from "../commerce/parts";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";

type Kind = (typeof taskKinds)[number];

/** P24a. The assignments of the student's courses. */
export const AssignmentsPage = () => <TasksPage kind="assignment" />;
/** P25a. The essays. */
export const WritingStudioPage = () => <TasksPage kind="essay" />;

function TasksPage({ kind }: { kind: Kind }) {
  const t = useTranslations("myTasks");
  const locale = useLocale();
  if (!useWorkspaceViewer()) return null;
  const none = (
    <StateMessage
      kind="empty"
      title={t(`none.${kind}`)}
      message={t("noneHelp")}
      actions={<Link href={destinationPath(locale, "student", "myCourses")}>{t("toCourses")}</Link>}
    />
  );
  return (
    <PageFrame title={t(`title.${kind}`)} intro={t(`intro.${kind}`)}>
      <OwnList path={withQuery("/tasks", { locale, kind })} reply={tasksResponseSchema} label={t(`title.${kind}`)} empty={none}>
        {(task) => <TaskCard key={task.id} task={task} />}
      </OwnList>
      <Section title={t("closedTitle")}>
        <OwnList path={withQuery("/written-work", { locale })} reply={writtenWorksResponseSchema} label={t("closedTitle")} empty={<p>{t("noneClosed")}</p>}>
          {(work) => <ClosedCard key={work.taskId} work={work} />}
        </OwnList>
      </Section>
    </PageFrame>
  );
}

export const workPath = (locale: ReturnType<typeof useLocale>, kind: Kind, taskId: string) => linkedPagePath(locale, kind === "essay" ? "writingTask" : "task", { taskId });

function TaskCard({ task: { id, courseId, courseTitle, title, kind, dueAt, state } }: { task: StudentTaskSummary }) {
  const t = useTranslations("myTasks");
  const locale = useLocale();
  return (
    <li className={commerce.item}>
      <Link href={linkedPagePath(locale, "studentCourse", { courseId })} className={commerce.note}>
        {courseTitle}
      </Link>
      <strong className={commerce.name}>
        <Link href={workPath(locale, kind, id)}>{title}</Link>
      </strong>
      <div className={commerce.row}>
        <StateBadge look={state === "submitted" || state === "marked" ? "good" : state === "notStarted" ? undefined : "wait"}>{t(`state.${state}`)}</StateBadge>
        <span className={commerce.note}>{dueAt ? t("due", { time: shownMoment(locale, dueAt) }) : t("noDue")}</span>
      </div>
    </li>
  );
}

function ClosedCard({ work: { taskId, kind, title, savedAt, submittedAt } }: { work: WrittenWorkSummary }) {
  const t = useTranslations("myTasks");
  const locale = useLocale();
  const last = [savedAt, submittedAt].filter((at) => at !== null).toSorted().at(-1);
  return (
    <li className={commerce.item}>
      <strong className={commerce.name}>
        <Link href={workPath(locale, kind, taskId)}>{title}</Link>
      </strong>
      <p className={commerce.note}>{[t(`kind.${kind}`), last && t("lastChanged", { date: shownDay(locale, last) })].filter(Boolean).join(" · ")}</p>
    </li>
  );
}
