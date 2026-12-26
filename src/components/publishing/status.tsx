"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ManagedCourseSummary } from "../../contracts/publishing";
import { shownMoment } from "../catalogue/format";
import styles from "./publishing.module.css";

type Status = Pick<ManagedCourseSummary, "working" | "live" | "archived" | "updatedAt">;

/** What visitors see and what is being written are two things, so an item can have two states. */
export function StatusLine({ item: { working, live, archived, updatedAt } }: { item: Status }) {
  const t = useTranslations("publishing");
  const locale = useLocale();
  return (
    <div className={styles.row}>
      {archived && <span className={styles.state}>{t("state.archived")}</span>}
      {live && (
        <span className={styles.state} data-look={live.state === "published" ? "live" : undefined}>
          {t(`state.${live.state}`)}
        </span>
      )}
      {working && !archived && (
        <span className={styles.state} data-look={working.state === "draft" ? undefined : "wait"}>
          {working.publishAt
            ? t("state.scheduled", { date: shownMoment(locale, working.publishAt) })
            : t(`state.${working.state as Exclude<typeof working.state, "scheduled">}`)}
        </span>
      )}
      <span className={styles.note}>{t("updated", { date: shownMoment(locale, updatedAt) })}</span>
    </div>
  );
}
