"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ManagedCourse } from "../../contracts/publishing";
import { shownMoment } from "../catalogue/format";
import styles from "./publishing.module.css";

export function CourseHistory({ history }: { history: ManagedCourse["history"] }) {
  const t = useTranslations("publishing");
  const locale = useLocale();
  if (history.length === 0) return <p>{t("noHistory")}</p>;
  return (
    <ul className={styles.list}>
      {history.map(({ at, action, number, byName, note }) => (
        <li key={`${at} ${action}`} className={styles.itemText}>
          <strong>{t(`event.${action}`)}</strong>
          <span className={styles.note}>
            {t("historyLine", { date: shownMoment(locale, at), number, name: byName ?? t("unknownPerson") })}
          </span>
          {note && <p style={{ whiteSpace: "pre-line" }}>{note}</p>}
        </li>
      ))}
    </ul>
  );
}
