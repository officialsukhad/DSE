"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { CourseDetail } from "../../contracts/catalogue";
import { linkedPagePath } from "../../contracts/routes";
import { useStudent } from "../catalogue/use-student";
import { useOffers } from "../offers/offers";

/** Beside "Add to cart", only while gifts or group places are on, and only for a course that they are for. */
export function GiveLink({ course: { id, enrolment, batches, bundledCourses } }: { course: CourseDetail }) {
  const t = useTranslations("buying");
  const locale = useLocale();
  const isStudent = useStudent().kind === "student";
  const { gifts, groups } = useOffers(isStudent);
  if (!isStudent || !(gifts || groups) || enrolment !== "open" || batches.length > 0 || bundledCourses.length > 0) return null;
  return <Link href={linkedPagePath(locale, "giveCourse", { courseId: id })}>{t("forOthers")}</Link>;
}
