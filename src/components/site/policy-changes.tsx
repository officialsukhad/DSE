"use client";

import { useLocale, useTranslations } from "next-intl";
import { policyChangesResponseSchema } from "../../contracts/requests";
import type { PageKey } from "../../contracts/publishing";
import { shownDay } from "../catalogue/format";
import { usePublicRead, withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";

/** What changes in our policies, and from when. Nothing is shown while nothing is announced, or while that is not known. */
export function PolicyChanges({ only }: { only?: PageKey }) {
  const t = useTranslations("policyChanges");
  const locale = useLocale();
  const { data } = usePublicRead(withQuery("/policy-changes", { locale }), policyChangesResponseSchema);
  const items = data?.items.filter(({ key }) => !only || key === only) ?? [];
  if (items.length === 0) return null;
  return (
    <aside aria-label={t("title")} className={commerce.box}>
      <strong>{t("title")}</strong>
      <ul className={commerce.plain}>
        {items.map(({ key, title, summary, startsAt }) => (
          <li key={key}>
            <p>{t("from", { title, day: shownDay(locale, startsAt) })}</p>
            <p>{summary}</p>
          </li>
        ))}
      </ul>
      <p className={commerce.note}>{t("until")}</p>
    </aside>
  );
}
