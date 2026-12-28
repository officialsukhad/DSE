"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { shownDay, shownMoment } from "../catalogue/format";
import styles from "../commerce/commerce.module.css";
import { TextField } from "../controls/text-field";
import { hongKongToday, momentOf } from "../learning/time";
import { addDays } from "../planning/days";

type PeriodProps = {
  /** Days before today that it begins with. */
  before?: number;
  children: (from: string, to: string) => ReactNode;
};

/** The days that figures are about. Four weeks until today at first, and never more than a year. */
export function Period({ before = 27, children }: PeriodProps) {
  const t = useTranslations("period");
  const [days, setDays] = useState(() => {
    const today = hongKongToday();
    return { from: addDays(today, -before), to: today };
  });
  const isWrong = !days.from || !days.to || days.from > days.to;
  const isLong = !isWrong && addDays(days.from, 365) < days.to;
  return (
    <>
      <div className={styles.fields}>
        <TextField type="date" label={t("from")} value={days.from} onChange={(from) => setDays({ ...days, from })} />
        <TextField type="date" label={t("to")} value={days.to} onChange={(to) => setDays({ ...days, to })} />
      </div>
      {isWrong || isLong ? <p role="alert">{t(isWrong ? "daysWrong" : "tooLong")}</p> : children(days.from, days.to)}
    </>
  );
}

/** What these days are called, and when the figures were worked out. */
export function usePeriodWords({ from, to, asOf }: { from: string; to: string; asOf: string }) {
  const t = useTranslations("period");
  const locale = useLocale();
  const range = t("range", { from: shownDay(locale, momentOf(from)), to: shownDay(locale, momentOf(to)) });
  return { range, asOf: t("asOf", { range, time: asOf && shownMoment(locale, asOf) }) };
}
