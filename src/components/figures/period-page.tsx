"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { periodDetailSchema, periodsResponseSchema } from "../../contracts/performance";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownLength } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { StudentFrame } from "../learning/student-frame";
import { momentOf } from "../learning/time";
import styles from "./figures.module.css";
import { PerformanceFigures } from "./performance-figures";
import { Topics } from "./performance-page";

/** P20a. One week or month, beside the one before it. It prints as it stands. */
export function PeriodPage({ periodKey }: { periodKey: string }) {
  const t = useTranslations("performance");
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery(`/performance/periods/${encodeURIComponent(periodKey)}`, { locale }), periodDetailSchema);
  const isWeek = periodKey.includes("W");
  const back = { href: destinationPath(locale, "student", "performance"), label: t("title") };
  return (
    <StudentFrame
      title={t(isWeek ? "weekTitle" : "monthTitle")}
      back={back}
      isWide
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
      gone={{ title: t(isWeek ? "weekTitle" : "monthTitle"), message: t("noSuchPeriod"), ...back }}
    >
      {data && (
        <>
          <p>{t("range", { from: shownDay(locale, momentOf(data.period.from)), to: shownDay(locale, momentOf(data.period.to)) })}</p>
          <p className={commerce.note}>{t(data.period.isFinal ? "final" : "stillOpen")}</p>
          <PerformanceFigures figures={data.period} before={data.before} from="" />
          {!data.before && <p className={commerce.note}>{t("noBefore")}</p>}
          <Topics topics={data.topics} />
          <div className={styles.noPrint}>
            <Button variant="outline" onPress={() => window.print()}>
              {t("print")}
            </Button>
          </div>
        </>
      )}
    </StudentFrame>
  );
}

/** This week on the student's home page. If it cannot be read, the rest of the page still works. */
export function ThisWeek() {
  const t = useTranslations("performance");
  const c = useTranslations("course");
  const locale = useLocale();
  const { data } = useOwn(withQuery("/performance/periods", { kind: "week", limit: "1" }), periodsResponseSchema);
  const week = data?.items[0];
  if (!week || week.isFinal) return null;
  return (
    <Section title={t("thisWeek")}>
      <ul className={commerce.plain}>
        <li>
          {t("figure.timed")}: {shownLength(c, Math.round(week.timedSeconds / 60))}
          {week.goalMinutes !== null && ` · ${t("goal", { goal: shownLength(c, week.goalMinutes) })}`}
        </li>
        <li>{t("weekLessons", { count: week.lessonsDone })}</li>
        {week.plannedTotal > 0 && <li>{t("weekPlanned", { done: week.plannedDone, total: week.plannedTotal })}</li>}
      </ul>
      <p>
        <Link href={linkedPagePath(locale, "performancePeriod", { periodKey: week.key })}>{t("openWeek")}</Link>
      </p>
    </Section>
  );
}
