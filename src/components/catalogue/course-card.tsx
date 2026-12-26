"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import type { CourseSummary } from "../../contracts/catalogue";
import { linkedPagePath } from "../../contracts/routes";
import { Artwork } from "./artwork";
import styles from "./course-card.module.css";
import { shownExamYear, shownList, shownPrice } from "./format";
import { HeartButton } from "./heart-button";

type CourseCardProps = {
  course: CourseSummary;
  /** The heading level that fits the page around it. */
  level?: 2 | 3;
  /** Such as the choice to compare. */
  extra?: ReactNode;
};

/** One course in a list. The title is the link, so a screen reader hears each course once. */
export function CourseCard({ course, level = 2, extra }: CourseCardProps) {
  const t = useTranslations("course");
  const locale = useLocale();
  const Heading = `h${level}` as const;
  const forms = shownList(locale, course.forms.map((form) => t(`form.${form}`)));
  return (
    <article className={styles.card}>
      <Artwork name={course.artwork} className={styles.art!} />
      <div className={styles.body}>
        <p className={styles.kicker}>
          {course.subject.name} · {t(`type.${course.type}`)}
        </p>
        <Heading className={styles.title}>
          <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: course.slug })} className={styles.link}>
            {course.title}
          </Link>
        </Heading>
        <p className={styles.facts}>
          {shownExamYear(t, course.examYear)} · {forms} · {t("taughtIn", { language: t(`language.${course.teachingLanguage}`) })}
        </p>
        {course.tutors.length > 0 && (
          <p className={styles.facts}>{shownList(locale, course.tutors.map(({ name }) => name))}</p>
        )}
        <div className={styles.foot}>
          <strong className={styles.price}>{shownPrice(locale, course.price)}</strong>
          <span className={styles.badge}>{t(`enrolment.${course.enrolment}`)}</span>
          <span className={styles.heart}>
            <HeartButton courseId={course.id} title={course.title} />
          </span>
        </div>
        {extra}
      </div>
    </article>
  );
}

/** Cards of equal height in as many columns as fit. */
export function CourseGrid({ courses, level, extra }: {
  courses: readonly CourseSummary[];
  level?: 2 | 3;
  extra?: (course: CourseSummary) => ReactNode;
}) {
  return (
    <ul className={styles.grid}>
      {courses.map((course) => (
        <li key={course.id}>
          <CourseCard course={course} {...(level && { level })} extra={extra?.(course)} />
        </li>
      ))}
    </ul>
  );
}
