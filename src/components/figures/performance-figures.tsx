"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { Period, Performance, Share } from "../../contracts/performance";
import { shownLength } from "../catalogue/format";
import { Figure, Figures } from "./figure";
import styles from "./figures.module.css";

type Counted = Omit<Period, "key" | "from" | "to" | "isFinal"> | Performance;

/** A share in words. Too little says how much there is, and how much it takes. */
export function useShare() {
  const t = useTranslations("performance");
  const locale = useLocale();
  const percent = (value: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(value / 100);
  return {
    percent,
    /** Null when there is too little. */
    valueOf: (share: Share) => (share.state === "ready" ? percent(share.percent) : null),
    source: (share: Share) => (share.state === "ready" ? t("fromAnswers", { count: share.of }) : t("needsAnswers", { count: share.of, needed: share.needed })),
    whole: (share: Share) => (share.state === "ready" ? `${percent(share.percent)} (${t("fromAnswers", { count: share.of })})` : t("needsAnswers", { count: share.of, needed: share.needed })),
  };
}

/** What a student did in a time. `before` is the same for the time before it. */
export function PerformanceFigures({ figures, before = null, from }: { figures: Counted; before?: Counted | null; from: ReactNode }) {
  const t = useTranslations("performance");
  const c = useTranslations("course");
  const shares = useShare();
  const time = (seconds: number) => shownLength(c, Math.round(seconds / 60));
  const compared = (words: ReactNode, earlier: string | null | undefined) => (
    <>
      {words}
      {before && <span className={styles.before}>{earlier ? t("before", { value: earlier }) : t("beforeUnknown")}</span>}
    </>
  );
  const count = (label: "activeDays" | "lessonsDone" | "testsDone" | "tasksSubmitted" | "mistakesAdded" | "mistakesResolved") => (
    <Figure key={label} label={t(`figure.${label}`)} value={String(figures[label])} notEnough={t("notEnough")} source={compared(from, before && String(before[label]))} />
  );
  const { accuracy, secondsPerAnswer, goalMinutes, plannedDone, plannedTotal } = figures;
  return (
    <Figures>
      <Figure label={t("figure.timed")} value={time(figures.timedSeconds)} notEnough={t("notEnough")} source={compared(goalMinutes === null ? t("timedFrom") : t("goal", { goal: shownLength(c, goalMinutes) }), before && time(before.timedSeconds))} />
      <Figure label={t("figure.watched")} value={time(figures.watchedSeconds)} notEnough={t("notEnough")} source={compared(t("watchedFrom"), before && time(before.watchedSeconds))} />
      <Figure label={t("figure.accuracy")} value={shares.valueOf(accuracy)} notEnough={t("notEnough")} source={compared(shares.source(accuracy), before && shares.valueOf(before.accuracy))} />
      <Figure
        label={t("figure.speed")}
        value={secondsPerAnswer === null ? null : t("seconds", { count: Math.round(secondsPerAnswer) })}
        notEnough={t("notEnough")}
        source={compared(t("speedFrom"), before?.secondsPerAnswer == null ? null : t("seconds", { count: Math.round(before.secondsPerAnswer) }))}
      />
      <Figure label={t("figure.planned")} value={plannedTotal === 0 ? null : t("ofTotal", { done: plannedDone, total: plannedTotal })} notEnough={t("nothingPlanned")} source={compared(t("plannedFrom"), before && before.plannedTotal > 0 ? t("ofTotal", { done: before.plannedDone, total: before.plannedTotal }) : null)} />
      {(["activeDays", "lessonsDone", "testsDone", "tasksSubmitted", "mistakesAdded", "mistakesResolved"] as const).map(count)}
    </Figures>
  );
}
