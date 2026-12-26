"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { I18nProvider } from "react-aria-components";
import { catalogueOptionsSchema, courseLanguages, courseSorts, forms } from "../../contracts/catalogue";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import styles from "./catalogue.module.css";
import { centsOf, dollarsOf, type CourseFilters, type FilterKey } from "./course-filters";
import { offeredTypes } from "./offered";
import { usePublicRead, withQuery } from "./public-read";
import { useAddressText } from "./use-address-text";
import { maximumSearchLength } from "./use-typed-search";

type CatalogueFiltersProps = {
  filters: CourseFilters;
  hasType: boolean;
  onChange: (part: CourseFilters, options?: { isTyping?: boolean }) => void;
};

const moreKeys: readonly FilterKey[] = ["tutor", "form", "examYear", "teachingLanguage", "examLanguage", "minCents", "maxCents"];
const everything = "all";

export function CatalogueFilters({ filters, hasType, onChange }: CatalogueFiltersProps) {
  const t = useTranslations("catalogue");
  const c = useTranslations("course");
  const locale = useLocale();
  const { data: options, failure } = usePublicRead(withQuery("/catalogue/options", { locale }), catalogueOptionsSchema);
  const search = useAddressText(filters.q ?? "", (q) => onChange({ q }, { isTyping: true }));
  const [hasMoreAtStart] = useState(() => moreKeys.some((key) => filters[key]));

  /** One list to pick from. What is chosen stays in it, even if no published course has it now. */
  const pick = (key: FilterKey, label: string, choices: readonly { id: string; label: string }[]) => {
    const current = filters[key];
    const isListed = !current || choices.some(({ id }) => id === current);
    return (
      <Select
        label={label}
        placeholder={t("any")}
        options={[{ id: everything, label: t("any") }, ...choices, ...(isListed ? [] : [{ id: current, label: current }])]}
        value={current ?? everything}
        onChange={(id) => onChange({ [key]: id === everything || id === null ? "" : String(id) })}
      />
    );
  };
  const languages = courseLanguages.map((id) => ({ id, label: c(`language.${id}`) }));
  const used = moreKeys.filter((key) => filters[key]).length;
  return (
    <I18nProvider locale={locale}>
      <div role="search" aria-label={t("searchCourses")} className={styles.filters}>
        <div className={styles.row}>
          <TextField {...search.fieldProps} type="search" label={t("searchCourses")} maxLength={maximumSearchLength} />
          {pick("subject", t("subject"), options?.subjects.map(({ key, name }) => ({ id: key, label: name })) ?? [])}
          {hasType && pick("type", t("type"), offeredTypes().map((id) => ({ id, label: c(`type.${id}`) })))}
          <Select
            label={t("sort")}
            placeholder={t("newest")}
            options={courseSorts.map((id) => ({ id, label: t(id) }))}
            value={filters.sort ?? "newest"}
            onChange={(id) => onChange({ sort: id === "newest" ? "" : String(id) })}
          />
        </div>
        <details open={hasMoreAtStart} className={styles.more}>
          <summary>
            {t("moreFilters")}
            {used > 0 && <span className={styles.used}>{t("filtersUsed", { count: used })}</span>}
          </summary>
          <div className={styles.row}>
            {pick("tutor", t("tutor"), options?.tutors.map(({ slug, name }) => ({ id: slug, label: name })) ?? [])}
            {pick("form", t("form"), forms.map((id) => ({ id, label: c(`form.${id}`) })))}
            {pick(
              "examYear",
              t("examYear"),
              options?.examYears.map((year) => ({ id: String(year), label: c("examYear", { year: String(year) }) })) ?? [],
            )}
            {pick("teachingLanguage", t("teachingLanguage"), languages)}
            {pick("examLanguage", t("examLanguage"), languages)}
            <PriceField label={t("lowestPrice")} cents={filters.minCents} onChange={(minCents) => onChange({ minCents }, { isTyping: true })} />
            <PriceField label={t("highestPrice")} cents={filters.maxCents} onChange={(maxCents) => onChange({ maxCents }, { isTyping: true })} />
          </div>
        </details>
        {failure && <p role="status">{t("optionsFailed")}</p>}
      </div>
    </I18nProvider>
  );
}

function PriceField({ label, cents, onChange }: { label: string; cents: string | undefined; onChange: (cents: string) => void }) {
  const t = useTranslations("catalogue");
  const [isWrong, setIsWrong] = useState(false);
  const typed = useAddressText(dollarsOf(cents), (text) => {
    const next = text === "" ? "" : centsOf(text);
    setIsWrong(next === null);
    if (next !== null) onChange(next);
  });
  return (
    <TextField {...typed.fieldProps} label={label} help={t("priceHelp")} inputMode="numeric" autoComplete="off" isInvalid={isWrong} maxLength={8} />
  );
}
