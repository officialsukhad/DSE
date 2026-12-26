"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { maximumCompared, type CourseDetail } from "../../contracts/catalogue";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { StateMessage } from "../states/state-message";
import styles from "./catalogue.module.css";
import table from "./compare-page.module.css";
import { comparedQuery, readCompared, setCompared } from "./compared";
import { CoursesLoading } from "./courses-loading";
import { shownExamYear, shownLength, shownList, shownPrice } from "./format";
import { useCourses } from "./use-courses";

/** Up to three courses side by side. The page's address names them, so it can be shared. */
export function ComparePage() {
  const t = useTranslations();
  const c = useTranslations("course");
  const locale = useLocale();
  const slugs = readCompared(useSearchParams().get("courses"));
  const { courses, hasMissing, failure, isLoading, retry } = useCourses(slugs);
  const catalogue = destinationPath(locale, "public", "courses");

  const remove = (slug: string) => {
    setCompared(slug, false);
    const next = readCompared(new URLSearchParams(location.search).get("courses")).filter((other) => other !== slug);
    history.replaceState(null, "", location.pathname + comparedQuery(next));
  };

  const rows: { label: string; value: (course: CourseDetail) => ReactNode }[] = [
    { label: t("compare.price"), value: ({ price }) => <strong>{shownPrice(locale, price)}</strong> },
    { label: t("compare.enrolment"), value: ({ enrolment }) => c(`enrolment.${enrolment}`) },
    { label: t("compare.subject"), value: ({ subject }) => subject.name },
    { label: t("compare.type"), value: ({ type }) => c(`type.${type}`) },
    { label: t("compare.forms"), value: ({ forms }) => shownList(locale, forms.map((form) => c(`form.${form}`))) },
    { label: t("compare.examYear"), value: ({ examYear }) => shownExamYear(c, examYear) },
    { label: t("compare.teachingLanguage"), value: ({ teachingLanguage }) => c(`language.${teachingLanguage}`) },
    { label: t("compare.examLanguage"), value: ({ examLanguage }) => c(`language.${examLanguage}`) },
    {
      label: t("compare.tutors"),
      value: ({ tutors }) => (tutors.length ? shownList(locale, tutors.map(({ name }) => name)) : t("compare.unknown")),
    },
    { label: t("compare.lessons"), value: ({ lessonCount }) => c("lessons", { count: lessonCount }) },
    {
      label: t("compare.duration"),
      value: ({ totalMinutes }) => (totalMinutes ? shownLength(c, totalMinutes) : t("compare.unknown")),
    },
    { label: t("compare.access"), value: ({ accessDays }) => t("coursePage.access", { days: accessDays }) },
    {
      label: t("compare.includes"),
      value: ({ includes }) =>
        includes.length ? shownList(locale, includes.map((item) => c(`includes.${item}`))) : t("compare.unknown"),
    },
  ];
  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1>{t("compare.title")}</h1>
        <p>{t("compare.intro", { count: maximumCompared })}</p>
      </div>
      {hasMissing && <p role="status">{t("compare.gone")}</p>}
      {failure ? (
        <StateMessage
          kind="error"
          {...failureWording(t, failure)}
          actions={
            <Button variant="outline" onPress={retry}>
              {t("action.tryAgain")}
            </Button>
          }
        />
      ) : isLoading ? (
        <CoursesLoading onRetry={retry} />
      ) : courses.length === 0 ? (
        <StateMessage
          kind="empty"
          title={t("compare.emptyTitle")}
          message={t("compare.empty")}
          actions={<Link href={catalogue}>{t("compare.choose")}</Link>}
        />
      ) : (
        <>
          {/* It scrolls sideways on a phone, also with the keyboard. */}
          <div role="region" aria-label={t("compare.title")} tabIndex={0} className={table.scroller}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th scope="col">{t("compare.feature")}</th>
                  {courses.map(({ slug, title }) => (
                    <th key={slug} scope="col">
                      <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: slug })}>{title}</Link>
                      <Button aria-label={t("compare.remove", { title })} onPress={() => remove(slug)}>
                        {t("action.remove")}
                      </Button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ label, value }) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {courses.map((course) => (
                      <td key={course.slug}>{value(course)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {courses.length < maximumCompared && (
            <p>
              <Link href={catalogue}>{t("compare.addAnother")}</Link>
            </p>
          )}
        </>
      )}
    </div>
  );
}
