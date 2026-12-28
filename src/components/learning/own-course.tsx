"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { managedCoursesResponseSchema } from "../../contracts/publishing";
import { destinationPath } from "../../contracts/routes";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { useStore } from "../identity/store";
import { shownIn } from "../publishing/form-values";
import styles from "../publishing/publishing.module.css";
import { useAll } from "../publishing/use-all";
import { StateMessage } from "../states/state-message";
import { chooseCourse, chosenCourse } from "./chosen-course";

type OwnCourseProps = {
  /** More choices beside the course. */
  beside?: ReactNode;
  children: (courseId: string) => ReactNode;
};

/** Asks which of the tutor's own courses, and shows what belongs to it. */
export function OwnCourse({ beside, children }: OwnCourseProps) {
  const t = useTranslations();
  const locale = useLocale();
  const courses = useAll(withQuery("/managed-courses", { view: "own" }), managedCoursesResponseSchema);
  const chosen = useStore(chosenCourse);
  if (!courses.items) {
    if (!courses.hasFailed) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
    return (
      <StateMessage
        kind="error"
        title={t("items.coursesFailed")}
        actions={
          <Button variant="outline" onPress={courses.reload}>
            {t("action.tryAgain")}
          </Button>
        }
      />
    );
  }
  const course = courses.items.find(({ id }) => id === chosen) ?? courses.items[0];
  if (!course) {
    return (
      <StateMessage
        kind="empty"
        title={t("items.noCourse")}
        message={t("items.noCourseHelp")}
        actions={<Link href={destinationPath(locale, "tutor", "courseBuilder")}>{t("courseEditor.listTitle")}</Link>}
      />
    );
  }
  return (
    <>
      <div className={styles.pair}>
        <Select
          label={t("items.course")}
          placeholder={t("publishing.choose")}
          options={courses.items.map(({ id, title: name }) => ({ id, label: shownIn(locale, name) || t("publishing.untitled") }))}
          value={course.id}
          onChange={(key) => chooseCourse(String(key))}
        />
        {beside}
      </div>
      {children(course.id)}
    </>
  );
}
