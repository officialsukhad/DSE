import "server-only";
import { dayAfter, daysBetween, weekdayOf } from "./place";

/** Weeks and months. A week starts on Monday, and belongs to the year that holds its Thursday. */

export interface Span {
  readonly key: string;
  readonly from: string;
  readonly to: string;
}

const pad = (value: number) => String(value).padStart(2, "0");

export function spanOf(kind: "week" | "month", day: string): Span {
  if (kind === "month") {
    const from = `${day.slice(0, 7)}-01`;
    return { key: day.slice(0, 7), from, to: dayAfter(`${dayAfter(from, 31).slice(0, 7)}-01`, -1) };
  }
  const from = dayAfter(day, -weekdayOf(day));
  const year = dayAfter(from, 3).slice(0, 4);
  return { key: `${year}-W${pad(1 + Math.floor(daysBetween(`${year}-01-01`, dayAfter(from, 3)) / 7))}`, from, to: dayAfter(from, 6) };
}

/** Null for a key that no week or month has, such as week 53 of a year with 52. */
export function spanNamed(key: string): Span | null {
  const [, year, week, month] = /^(\d{4})-(?:W(\d{2})|(\d{2}))$/.exec(key) ?? [];
  if (year === undefined) return null;
  if (month !== undefined) return Number(month) >= 1 && Number(month) <= 12 ? spanOf("month", `${key}-01`) : null;
  // The fourth of January is always in the first week.
  const span = spanOf("week", dayAfter(`${year}-01-04`, (Number(week) - 1) * 7));
  return span.key === key ? span : null;
}

export const spanBefore = (span: Span): Span => spanOf(span.key.includes("W") ? "week" : "month", dayAfter(span.from, -1));
