/** Days as the server writes them, such as `2027-01-05`. They are days of the calendar in Hong Kong, never moments. */
import type { Locale } from "../../i18n/locales";

const milliseconds = 24 * 60 * 60 * 1000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayAt = (time: number) => new Date(time).toISOString().slice(0, 10);

export const addDays = (day: string, count: number) => dayAt(at(day) + count * milliseconds);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / milliseconds);
/** 0 is Monday. */
export const weekdayOf = (day: string) => (new Date(at(day)).getUTCDay() + 6) % 7;
export const weekOf = (day: string) => Array.from({ length: 7 }, (_, index) => addDays(day, index - weekdayOf(day)));
export const monthOf = (day: string) => day.slice(0, 7);
/** The whole weeks that hold the month of this day: 4, 5 or 6 of them. */
export function weeksOfMonth(day: string): string[][] {
  const month = monthOf(day);
  const weeks: string[][] = [];
  for (let week = weekOf(`${month}-01`); week.some((other) => monthOf(other) === month); week = weekOf(addDays(week[0]!, 7))) weeks.push(week);
  return weeks;
}
/** The same day of another month, or its last day. */
export function addMonths(day: string, count: number): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month - 1 + count + 1, 0));
  return `${last.toISOString().slice(0, 7)}-${String(Math.min(date, last.getUTCDate())).padStart(2, "0")}`;
}

const languages = { en: "en-HK", "zh-HK": "zh-HK" } as const;
const written = (locale: Locale, day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(languages[locale], { ...options, timeZone: "UTC" }).format(at(day));
/** Such as "Tuesday, 5 January 2027". */
export const fullDay = (locale: Locale, day: string) => written(locale, day, { dateStyle: "full" });
/** Such as "Tue, 5 Jan". */
export const shortDay = (locale: Locale, day: string) => written(locale, day, { weekday: "short", day: "numeric", month: "short" });
export const monthName = (locale: Locale, day: string) => written(locale, day, { month: "long", year: "numeric" });
export const weekdayName = (locale: Locale, day: string, width: "short" | "long" = "short") => written(locale, day, { weekday: width });
export const dayNumber = (day: string) => String(Number(day.slice(8)));
