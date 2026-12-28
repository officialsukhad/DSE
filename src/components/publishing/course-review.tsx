"use client";

import { useLocale, useTranslations } from "next-intl";
import { managedCourseSchema, type ManagedCourse } from "../../contracts/publishing";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownPrice } from "../catalogue/format";
import { CourseMaterials } from "../learning/material-review";
import { MoveCourse } from "../library/course-moves";
import { ActionPanel, type Action } from "./action-panel";
import { CourseChanges } from "./course-changes";
import { missingFromCourse, refusedCourse } from "./course-draft";
import { managedCoursePath } from "./course-editor";
import { CourseHistory } from "./course-history";
import { CoursePreview } from "./course-preview";
import { shownIn } from "./form-values";
import styles from "./publishing.module.css";
import { NeedsPermission, StaffFrame } from "./staff-frame";
import { StatusLine } from "./status";

/** P29a. One course, as a Super admin decides about it. */
export function CourseReviewPage({ courseId }: { courseId: string }) {
  return (
    <NeedsPermission anyOf={["course.approve"]}>
      <CourseReviewLoader key={courseId} courseId={courseId} />
    </NeedsPermission>
  );
}

function CourseReviewLoader({ courseId }: { courseId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data: course, failure, reload, set } = useOwn(managedCoursePath(courseId), managedCourseSchema);
  return (
    <StaffFrame
      title={course ? shownIn(locale, course.content.title) || t("publishing.untitled") : t("courseEditor.reviewTitle")}
      intro={
        course && (
          <>
            {course.ownerName && <p>{t("courseEditor.owner", { name: course.ownerName })}</p>}
            <StatusLine item={course} />
          </>
        )
      }
      backHref={destinationPath(locale, "admin", "courseApprovals")}
      isLoading={!course && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {course && <CourseReview course={course} onChanged={set} onOutdated={() => void reload()} />}
    </StaffFrame>
  );
}

/** What a tutor does with an own course is on the page where it is written. */
const decisions: readonly Action[] = ["approve", "return", "publish", "withdraw", "takeBack"];

type CourseReviewProps = { course: ManagedCourse; onChanged: (course: ManagedCourse) => void; onOutdated: () => void };

function CourseReview({ course, onChanged, onOutdated }: CourseReviewProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { id, version, content, liveContent, live, working, missingCourses } = course;
  // The server lets the owner edit, send in and take back, but never decide.
  const isOwn =
    course.canEdit ||
    course.actions.some((action) =>
      action === "takeBack" ? working?.state === "inReview" : action === "submit" || action === "archive" || action === "unarchive",
    );
  const offered = course.actions.filter((action) => decisions.includes(action) && !(isOwn && action === "takeBack"));
  return (
    <>
      {content.price && (
        <p>
          {t("courseEditor.field.price")}: <strong>{shownPrice(locale, content.price)}</strong>
        </p>
      )}
      {isOwn && <p className={styles.box}>{t("courseEditor.ownCourse")}</p>}
      {missingCourses.length > 0 && (
        <p className={`${styles.box} ${styles.warning}`}>{t("courseEditor.missingCourses", { count: missingCourses.length })}</p>
      )}
      <ActionPanel
        item={course}
        actions={offered}
        path={`${managedCoursePath(id)}/actions`}
        reply={managedCourseSchema}
        missing={() => missingFromCourse(t, content)}
        refused={(fields) => refusedCourse(t, fields)}
        withdrawNote={t("courseEditor.withdrawBundle")}
        onDone={onChanged}
        onOutdated={onOutdated}
      />
      <CoursePreview id={id} version={version} startsOpen />
      {content.type !== "bundle" && <CourseMaterials key={version} courseId={id} modules={content.modules} />}
      {working && (
        <section className={styles.section}>
          <h2>{t("courseEditor.compare")}</h2>
          {liveContent ? (
            <CourseChanges before={liveContent} after={content} />
          ) : (
            <p>{t(live ? "courseEditor.changedNone" : "courseEditor.firstTime")}</p>
          )}
        </section>
      )}
      <MoveCourse course={course} onMoved={onOutdated} />
      <section className={styles.section}>
        <h2>{t("publishing.history")}</h2>
        <CourseHistory history={course.history} />
      </section>
    </>
  );
}
