import { expect, it } from "vitest";
import { addDays, addMonths, daysBetween, fullDay, weekdayOf, weekOf, weeksOfMonth } from "@/components/planning/days";

it("counts days over months, years and 29 February", () => {
  expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
  expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  expect(daysBetween("2027-01-05", "2028-04-12")).toBe(463);
});
it("starts a week on Monday", () => {
  expect(weekdayOf("2027-01-04")).toBe(0);
  expect(weekOf("2027-01-10")).toEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);
});
it("shows a month in whole weeks, never more than the server's 42 days", () => {
  expect(weeksOfMonth("2027-02-14")).toHaveLength(4);
  expect(weeksOfMonth("2027-05-01").flat()).toHaveLength(42);
  for (let month = 1; month <= 12; month++) {
    const days = weeksOfMonth(`2028-${String(month).padStart(2, "0")}-15`).flat();
    expect(days.length).toBeLessThanOrEqual(42);
    expect(days).toContain(`2028-${String(month).padStart(2, "0")}-01`);
  }
});
it("stays in the next month when it is shorter", () => {
  expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
  expect(addMonths("2027-01-31", -1)).toBe("2026-12-31");
});
it("names the day of the calendar, whatever the computer's own time zone is", () => {
  expect(fullDay("en", "2027-01-05")).toBe("Tuesday, 5 January 2027");
  expect(fullDay("zh-HK", "2027-01-05")).toContain("1月5日");
});
