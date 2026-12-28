"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { ownedCoursesResponseSchema, type OwnedCourse } from "../../contracts/commerce";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { shownDay, shownLastDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { CourseInvitations } from "../giving/course-invitations";
import { FormerPurchases } from "../migration/former-purchases";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import styles from "./commerce.module.css";
import { OwnList, PageFrame, StateBadge } from "./parts";

const looks = { active: "good", upcoming: "wait", ended: undefined } as const;

export function MyCoursesPage() {
  const t = useTranslations();
  const locale = useLocale();
  /** Reads the list again, once a course came from the former shop or from someone else. */
  const [round, setRound] = useState(0);
  const again = () => setRound((count) => count + 1);
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame title={t("myCourses.title")} intro={t("myCourses.intro")}>
      <CourseInvitations onAccepted={again} />
      <FormerPurchases onAccepted={again} />
      <OwnList
        key={round}
        path={withQuery("/my-courses", { locale })}
        reply={ownedCoursesResponseSchema}
        label={t("myCourses.title")}
        empty={
          <StateMessage
            kind="empty"
            title={t("myCourses.none")}
            actions={<Link href={destinationPath(locale, "public", "courses")}>{t("cart.findCourses")}</Link>}
          />
        }
      >
        {(course) => <Owned key={course.courseId} course={course} />}
      </OwnList>
    </PageFrame>
  );
}

function Owned({ course: { courseId, state, title, type, slug, batch, startsAt, endsAt } }: { course: OwnedCourse }) {
  const t = useTranslations();
  const locale = useLocale();
  const end = shownLastDay(locale, endsAt);
  return (
    <li className={styles.item}>
      <div className={styles.itemHead}>
        <span className={styles.name}>{title}</span>
        <StateBadge look={looks[state]}>{t(`myCourses.state.${state}`)}</StateBadge>
      </div>
      <p className={styles.note}>{t(`course.type.${type}`)}</p>
      {batch && (
        <p>
          {batch.title} · {batch.timetable}
        </p>
      )}
      <p>
        {state === "upcoming"
          ? t("myCourses.from", { date: shownDay(locale, startsAt), date2: end })
          : t(state === "active" ? "myCourses.until" : "myCourses.ended", { date: end })}
      </p>
      {/* An ended course is listed, and no longer opens. */}
      {state !== "ended" && (
        <p>
          <Link href={linkedPagePath(locale, "studentCourse", { courseId })} aria-label={`${t("study.openCourse")}: ${title}`} className={styles.action}>
            {t("study.openCourse")}
          </Link>
        </p>
      )}
      {slug && (
        <p>
          <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: slug })} aria-label={`${t("myCourses.about")}: ${title}`}>
            {t("myCourses.about")}
          </Link>
        </p>
      )}
    </li>
  );
}
