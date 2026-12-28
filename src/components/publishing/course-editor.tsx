"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { managedCourseSchema, type ManagedCourse } from "../../contracts/publishing";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { Tabs } from "../controls/tabs";
import { CopyCourse } from "../library/course-moves";
import { ActionPanel } from "./action-panel";
import { checkCourse, courseTabs, missingFromCourse, refusedCourse, tabOfField, type CourseTab } from "./course-draft";
import { BasicsPart, OutlinePart, QuestionsPart, TextPart } from "./course-fields";
import { CourseHistory } from "./course-history";
import { CoursePreview } from "./course-preview";
import { DraftForm } from "./draft-form";
import { formOf, shownIn } from "./form-values";
import { focusField } from "./problem-list";
import styles from "./publishing.module.css";
import { NeedsPermission, StaffFrame } from "./staff-frame";
import { StatusLine } from "./status";
import { useDraft } from "./use-draft";

export const managedCoursePath = (id: string): `/${string}` => `/managed-courses/${encodeURIComponent(id)}`;

/** P12b. One course of the signed-in tutor. */
export function CourseEditorPage({ courseId }: { courseId: string }) {
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <CourseEditorLoader key={courseId} courseId={courseId} />
    </NeedsPermission>
  );
}

function CourseEditorLoader({ courseId }: { courseId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data: course, failure, reload, set } = useOwn(managedCoursePath(courseId), managedCourseSchema);
  return (
    <StaffFrame
      title={course ? shownIn(locale, course.content.title) || t("publishing.untitled") : t("courseEditor.listTitle")}
      intro={course && <StatusLine item={course} />}
      backHref={destinationPath(locale, "tutor", "courseBuilder")}
      isLoading={!course && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {course && <CourseEditor course={course} onChanged={set} onOutdated={() => void reload()} />}
    </StaffFrame>
  );
}

type CourseEditorProps = { course: ManagedCourse; onChanged: (course: ManagedCourse) => void; onOutdated: () => void };

function CourseEditor({ course, onChanged, onOutdated }: CourseEditorProps) {
  const t = useTranslations();
  const { id, version, content, working, live, canEdit, slugFixed } = course;
  const savedForm = useMemo(() => formOf(content), [content]);
  const work = useDraft(`course ${id}`, version, savedForm);
  const [tab, setTab] = useState<CourseTab>("basics");
  const [openModule, setOpenModule] = useState<string | null>(null);
  const { form, change } = work;

  const reveal = (name: string) => {
    setTab(tabOfField(name));
    const [list, index] = name.split(".");
    if (list === "modules" && index) setOpenModule(form.modules[Number(index)]?.id ?? null);
  };
  const parts = {
    basics: <BasicsPart form={form} change={change} slugFixed={slugFixed} />,
    text: <TextPart form={form} change={change} />,
    outline: <OutlinePart courseId={id} form={form} change={change} openModule={openModule} onOpenModule={setOpenModule} />,
    questions: <QuestionsPart form={form} change={change} />,
  };
  const comments = working?.state === "returned" ? course.history.find(({ action }) => action === "return")?.note : null;
  return (
    <>
      {comments && (
        <div className={`${styles.box} ${styles.warning}`}>
          <strong>{t("publishing.comments")}</strong>
          <p style={{ whiteSpace: "pre-line" }}>{comments}</p>
        </div>
      )}
      {course.missingCourses.length > 0 && (
        <p className={`${styles.box} ${styles.warning}`}>
          {t("courseEditor.missingCourses", { count: course.missingCourses.length })}
        </p>
      )}
      {canEdit ? (
        <>
          {working?.state === "approved" && <p className={styles.note}>{t("publishing.editsApproved")}</p>}
          {live?.state === "published" && <p className={styles.note}>{t("publishing.editsLive")}</p>}
          <DraftForm
            work={work}
            request={(typed) => ({ method: "PUT", path: `${managedCoursePath(id)}/draft`, body: { version, content: typed } })}
            reply={managedCourseSchema}
            check={(typed) => checkCourse(t, typed)}
            refused={(fields) => refusedCourse(t, fields)}
            onSaved={onChanged}
            onOutdated={onOutdated}
            reveal={reveal}
          >
            <Tabs
              label={t("courseEditor.tabsLabel")}
              selectedKey={tab}
              onSelectionChange={(key) => setTab(key as CourseTab)}
              items={courseTabs.map((part) => ({ id: part, label: t(`courseEditor.tabs.${part}`), content: parts[part] }))}
            />
          </DraftForm>
        </>
      ) : (
        <p>{t(working?.state === "inReview" ? "publishing.cannotEditReview" : "publishing.cannotEdit")}</p>
      )}
      <ActionPanel
        item={course}
        actions={course.actions}
        path={`${managedCoursePath(id)}/actions`}
        reply={managedCourseSchema}
        isUnsaved={canEdit && work.isChanged}
        missing={() => missingFromCourse(t, content)}
        refused={(fields) => refusedCourse(t, fields)}
        {...(canEdit && {
          onOpenProblem: (name: string) => {
            flushSync(() => reveal(name));
            focusField(name);
          },
        })}
        withdrawNote={t("courseEditor.withdrawBundle")}
        onDone={onChanged}
        onOutdated={onOutdated}
      />
      <CoursePreview id={id} version={version} />
      <CopyCourse course={course} />
      <section className={styles.section}>
        <h2>{t("publishing.history")}</h2>
        <CourseHistory history={course.history} />
      </section>
    </>
  );
}
