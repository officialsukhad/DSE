"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { Citation } from "../../contracts/assistant";
import { linkedPagePath } from "../../contracts/routes";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { shownTime } from "../learning/time";

/** Where an answer comes from. A link opens the second of the lesson or the page of the notes. */
export function Citations({ sources, isForStudent = false }: { sources: readonly Citation[]; isForStudent?: boolean }) {
  const t = useTranslations("ai");
  const locale = useLocale();
  if (sources.length === 0) return null;
  const nameOf = (source: Citation) =>
    source.kind === "lesson"
      ? source.atSeconds === null
        ? t("source.lesson", { title: source.title })
        : t("source.lessonAt", { title: source.title, time: shownTime(source.atSeconds) })
      : source.page === null
        ? t("source.document", { title: source.title })
        : t("source.documentAt", { title: source.title, page: source.page });
  const hrefOf = (source: Citation) =>
    source.kind === "lesson"
      ? withQuery(linkedPagePath(locale, "lesson", { courseId: source.courseId, lessonId: source.lessonId }) as `/${string}`, { at: source.atSeconds === null ? undefined : String(source.atSeconds) })
      : withQuery(linkedPagePath(locale, "reader", { documentId: source.documentId }) as `/${string}`, { page: source.page === null ? undefined : String(source.page) });
  return (
    <div>
      <strong>{t("sources")}</strong>
      <ul className={commerce.plain}>
        {sources.map((source, index) => (
          <li key={index}>
            {isForStudent && source.canOpen ? <Link href={hrefOf(source)}>{nameOf(source)}</Link> : nameOf(source)}
            {isForStudent && !source.canOpen && <span className={commerce.note}> {t("source.closed")}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
