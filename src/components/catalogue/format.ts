import type { useTranslations } from "next-intl";
import type { CourseSummary } from "../../contracts/catalogue";
import type { Locale } from "../../i18n/locales";

export type CourseWording = ReturnType<typeof useTranslations<"course">>;

const hongKong = "Asia/Hong_Kong";
/** Plain English would put the month first, as in the United States. */
const dateLocale = { en: "en-HK", "zh-HK": "zh-HK" } as const;

/** Cents are shown only when there are some, as in HK$630 and HK$480.50. */
export function shownPrice(locale: Locale, { amountCents, currency }: CourseSummary["price"]): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: "symbol",
    minimumFractionDigits: amountCents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amountCents / 100);
}

/** A moment as people in Hong Kong read it, wherever the reader is. */
export const shownMoment = (locale: Locale, moment: string) =>
  new Intl.DateTimeFormat(dateLocale[locale], { dateStyle: "medium", timeStyle: "short", timeZone: hongKong }).format(new Date(moment));

export const shownDay = (locale: Locale, moment: string) =>
  new Intl.DateTimeFormat(dateLocale[locale], { dateStyle: "long", timeZone: hongKong }).format(new Date(moment));

/** The last day of something that ends at this moment. What ends at midnight was open on the day before. */
export const shownLastDay = (locale: Locale, end: string) => shownDay(locale, new Date(Date.parse(end) - 1).toISOString());

export function shownLength(t: CourseWording, totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return t("minutes", { count: minutes });
  return minutes === 0 ? t("hours", { count: hours }) : t("hoursAndMinutes", { hours, minutes });
}

/** Several names in one line. `Intl.ListFormat` joins Chinese names with a space, which nobody writes. */
export const shownList = (locale: Locale, names: readonly string[]) => names.join(locale === "zh-HK" ? "、" : ", ");

export const shownExamYear = (t: CourseWording, year: number | null) =>
  year === null ? t("anyYear") : t("examYear", { year: String(year) });
