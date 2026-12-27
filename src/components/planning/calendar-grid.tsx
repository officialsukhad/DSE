"use client";

import type { ReactNode } from "react";
import type { Locale } from "../../i18n/locales";
import styles from "./calendar.module.css";
import { dayNumber, fullDay, monthName, monthOf, shortDay, weekdayName, weekOf, weeksOfMonth } from "./days";

export const calendarViews = ["day", "week", "month"] as const;
export type CalendarView = (typeof calendarViews)[number];

/** The days that a view shows, in order. */
export const daysOf = (view: CalendarView, day: string) => (view === "day" ? [day] : view === "week" ? weekOf(day) : weeksOfMonth(day).flat());

type CalendarGridProps = {
  locale: Locale;
  view: CalendarView;
  /** A day of the week or month that is open. */
  day: string;
  /** From the server. */
  today: string;
  todayLabel: string;
  /** What stands in a day. In a month there is little room. */
  children: (day: string) => ReactNode;
  /** Replaces the number of a day in a month, usually with a button that opens it. */
  dayButton?: (day: string, number: string, name: string) => ReactNode;
};

/** A day, a week or a month, with Monday first. A month is a table. The others are lists of days. */
export function CalendarGrid({ locale, view, day, today, todayLabel, children, dayButton }: CalendarGridProps) {
  if (view === "month") {
    const month = monthOf(day);
    return (
      <table className={styles.month}>
        <caption>{monthName(locale, day)}</caption>
        <thead>
          <tr>
            {weekOf(day).map((weekday) => (
              <th key={weekday} scope="col">
                <abbr title={weekdayName(locale, weekday, "long")}>{weekdayName(locale, weekday)}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOfMonth(day).map((week) => (
            <tr key={week[0]}>
              {week.map((other) => {
                const name = other === today ? `${fullDay(locale, other)}, ${todayLabel}` : fullDay(locale, other);
                return (
                  <td key={other} data-drop={other} data-today={other === today || undefined} data-outside={monthOf(other) !== month || undefined}>
                    {dayButton?.(other, dayNumber(other), name) ?? <time dateTime={other}>{dayNumber(other)}</time>}
                    {children(other)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return (
    <ol className={styles.days} data-view={view}>
      {daysOf(view, day).map((other) => (
        <li key={other} data-drop={other} data-today={other === today || undefined}>
          <h3>
            <time dateTime={other}>{view === "day" ? fullDay(locale, other) : shortDay(locale, other)}</time>
            {other === today && <span className={styles.today}>{todayLabel}</span>}
          </h3>
          {children(other)}
        </li>
      ))}
    </ol>
  );
}
