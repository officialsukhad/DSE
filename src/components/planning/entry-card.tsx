"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { FixedDate, PlanEntry } from "../../contracts/planner";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import commerce from "../commerce/commerce.module.css";
import { StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Menu } from "../controls/menu";
import { useTiltDrag } from "../controls/use-tilt-drag";
import { addDays } from "./days";
import styles from "./planner.module.css";
import { studySession } from "./planner-store";

/** The page that an entry opens, or null when there is none. */
export function entryPath(locale: Locale, link: PlanEntry["link"]): string | null {
  switch (link.kind) {
    case "lesson":
      return linkedPagePath(locale, "lesson", { courseId: link.courseId, lessonId: link.lessonId });
    case "document":
      return linkedPagePath(locale, "reader", { documentId: link.documentId });
    case "test":
      return destinationPath(locale, "student", "mockTests");
    case "task":
      return linkedPagePath(locale, "task", { taskId: link.taskId });
    default:
      return null;
  }
}

type EntryCardProps = {
  entry: PlanEntry;
  today: string;
  /** Dragging is an extra. The menu does the same. */
  canDrag: boolean;
  isBusy: boolean;
  isDisabled: boolean;
  onDone: () => void;
  onMove: (day: string) => void;
  onRemove: () => void;
  onEdit: () => void;
};

export function EntryCard({ entry, today, canDrag, isBusy, isDisabled, onDone, onMove, onRemove, onEdit }: EntryCardProps) {
  const t = useTranslations("planner");
  const locale = useLocale();
  const { id, title, subject, kind, startsAt, minutes, isDone, isMissed, isKept, source, reason, link } = entry;
  const { thing, handle } = useTiltDrag<HTMLLIElement>(onMove);
  const href = entryPath(locale, link);
  const tomorrow = addDays(today, 1);
  const move = (day: string, label: string) => (entry.day === day ? [] : [{ id: day, label, isDisabled, onAction: () => onMove(day) }]);
  return (
    <li ref={thing} className={styles.entry} data-done={isDone || undefined} aria-busy={isBusy}>
      <div className={styles.entryHead}>
        <Checkbox label={title} aria-label={t("doneLabel", { title })} isSelected={isDone} isDisabled={isBusy || isDisabled} onChange={onDone} />
        {canDrag && !isDone && (
          <span {...handle} className={styles.handle} aria-hidden="true" data-testid="handle">
            ⠿
          </span>
        )}
      </div>
      <p className={commerce.note}>{[t(`kinds.${kind}`), startsAt, t("minutes", { count: minutes })].filter(Boolean).join(" · ")}</p>
      {isMissed && <StateBadge look="wait">{t("isMissed")}</StateBadge>}
      {reason && <p className={commerce.note}>{t(`reasons.${reason}`)}</p>}
      {source === "plan" && isKept && !isDone && <p className={commerce.note}>{t("kept")}</p>}
      <div className={commerce.row}>
        {href && (
          <Link href={href} aria-label={`${t("open")}: ${title}`}>
            {t("open")}
          </Link>
        )}
        <Menu
          trigger={
            <Button variant="outline" isBusy={isBusy} aria-label={t("actionsLabel", { title })}>
              {t("actions")}
            </Button>
          }
          items={[
            ...(isDone ? [] : [...move(today, t("moveToday")), ...move(tomorrow, t("moveTomorrow"))]),
            { id: "edit", label: t("edit"), onAction: onEdit },
            ...(isDone ? [] : [{ id: "timer", label: t("studyThis"), onAction: () => studySession.set({ ...studySession.get(), entry: { id, title, subject } }) }]),
            { id: "remove", label: t("remove"), isDisabled, onAction: onRemove },
          ]}
        />
      </div>
    </li>
  );
}

/** Deadlines and exams. They come from somewhere else, so they cannot be moved here. */
export function FixedDates({ dates }: { dates: readonly FixedDate[] }) {
  const t = useTranslations("planner");
  const locale = useLocale();
  if (dates.length === 0) return null;
  return (
    <ul className={styles.entries}>
      {dates.map(({ kind, title, startsAt, taskId }) => (
        <li key={`${kind} ${taskId ?? title}`} className={styles.fixed}>
          <strong>{t(`fixed.${kind}`)}</strong> {taskId ? <Link href={linkedPagePath(locale, "task", { taskId })}>{title}</Link> : title}
          {startsAt && ` · ${startsAt}`}
        </li>
      ))}
    </ul>
  );
}
