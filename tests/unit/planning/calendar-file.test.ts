import { describe, expect, it } from "vitest";
import { calendarFile, type CalendarEvent } from "@/components/planning/calendar-file";

const event: CalendarEvent = { id: "one", title: "Algebra", day: "2027-01-05", startsAt: "18:30", minutes: 45 };
const now = Date.parse("2027-01-04T02:00:00Z");
const file = (change: Partial<CalendarEvent> = {}) => calendarFile("My plan", [{ ...event, ...change }], now);
/** As a calendar reads it: folded lines are one line again. */
const linesOf = (text: string) => text.replaceAll("\r\n ", "").split("\r\n");

describe("calendar file", () => {
  it("writes a time in Hong Kong as the same moment everywhere", () => {
    expect(linesOf(file())).toEqual(expect.arrayContaining(["DTSTART:20270105T103000Z", "DTEND:20270105T111500Z", "DTSTAMP:20270104T020000Z", "UID:one@dse-celestial"]));
  });
  it("puts an early morning on the day before in UTC, and a late evening past midnight", () => {
    expect(linesOf(file({ startsAt: "07:00" }))).toContain("DTSTART:20270104T230000Z");
    expect(linesOf(file({ startsAt: "23:30", minutes: 60 }))).toContain("DTEND:20270105T163000Z");
  });
  it("writes a whole day without a time, up to the next day", () => {
    expect(linesOf(file({ day: "2027-12-31", startsAt: null }))).toEqual(expect.arrayContaining(["DTSTART;VALUE=DATE:20271231", "DTEND;VALUE=DATE:20280101"]));
  });
  it("escapes what has a meaning in the file, so that no text can add a line of its own", () => {
    expect(linesOf(file({ title: "Read, write; then a\\b\r\nEND:VEVENT\u0007" }))).toContain("SUMMARY:Read\\, write\\; then a\\\\b\\nEND:VEVENT");
  });
  it("folds long lines at 75 bytes without cutting a Chinese character", () => {
    const title = "二次方程及函數圖像的應用，".repeat(10);
    const text = file({ title });
    const size = new TextEncoder();
    for (const line of text.split("\r\n")) expect(size.encode(line).length).toBeLessThanOrEqual(75);
    expect(text).not.toContain("\uFFFD");
    expect(linesOf(text)).toContain(`SUMMARY:${title}`);
  });
  it("ends every line as the format asks, and is whole without events", () => {
    expect(file().replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    expect(calendarFile("Plan", [], now)).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]+END:VCALENDAR\r\n$/);
  });
});
