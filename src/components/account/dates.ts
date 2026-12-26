import type { Locale } from "../../i18n/locales";

export const shownDate = (locale: Locale, moment: string | number) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(moment));

export const shownTime = (locale: Locale, moment: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(moment));
