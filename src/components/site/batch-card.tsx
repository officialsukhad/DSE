"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { Batch } from "../../contracts/catalogue";
import { linkedPagePath } from "../../contracts/routes";
import { shownMoment } from "../catalogue/format";
import styles from "./site.module.css";

/** Says how large the class is, never how many places are left, because nobody knows that before enrolment opens. */
export function BatchCard({ batch }: { batch: Batch }) {
  const t = useTranslations("batch");
  const c = useTranslations("course");
  const locale = useLocale();
  return (
    <article className={styles.card}>
      <h3>{batch.title}</h3>
      <p>
        <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: batch.course.slug })}>{batch.course.title}</Link>
      </p>
      <p>
        {t("starts", { date: shownMoment(locale, batch.startsAt) })} ({t("hongKongTime")})
      </p>
      <p>{batch.timetable}</p>
      <p className={styles.note}>
        {t("places", { count: batch.places })} · {c(`enrolment.${batch.enrolment}`)}
      </p>
    </article>
  );
}
