/** A calendar file (RFC 5545) made in the browser from the entries on the page. Nothing is sent anywhere, and nobody can subscribe to it. */
export type CalendarEvent = {
  /** Stays the same, so that a file that is imported again changes the event and adds none. */
  id: string;
  title: string;
  /** Such as `2027-01-05`, a day in Hong Kong. */
  day: string;
  /** Such as `18:30`. Null is an event for the whole day. */
  startsAt: string | null;
  /** Null when nobody knows how long it is. The event then has a start only. */
  minutes: number | null;
  note?: string;
};

const hongKongHours = 8;
const milliseconds = 60_000;
const digits = (moment: number) => new Date(moment).toISOString().replace(/[-:]|\.\d{3}/g, "");
const plainDay = (day: string) => day.replaceAll("-", "");
/** Commas, semicolons, backslashes and new lines have a meaning of their own in the file. Other control characters are not allowed. */
const escaped = (text: string) =>
  text
    .replace(/\\/g, "\\\\")
    .replace(/[,;]/g, "\\$&")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");

const bytes = new TextEncoder();
/** At most 75 bytes in a line. The next one starts with a space. A character is never cut in two. */
function folded(line: string): string {
  const lines: string[] = [];
  let current = "";
  let size = 0;
  for (const character of line) {
    const length = bytes.encode(character).length;
    if (size + length > 75) {
      lines.push(current);
      current = " ";
      size = 1;
    }
    current += character;
    size += length;
  }
  return [...lines, current].join("\r\n");
}

/** `now` is when the file is made. Times are written in UTC, so every calendar shows the right moment without knowing Hong Kong. */
export function calendarFile(name: string, events: readonly CalendarEvent[], now: number): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DSE Celestial//Study plan//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${escaped(name)}`];
  for (const { id, title, day, startsAt, minutes, note } of events) {
    lines.push("BEGIN:VEVENT", `UID:${escaped(id)}@dse-celestial`, `DTSTAMP:${digits(now)}`);
    if (startsAt === null) {
      const next = new Date(Date.parse(`${day}T00:00:00Z`) + 24 * 60 * milliseconds).toISOString().slice(0, 10);
      lines.push(`DTSTART;VALUE=DATE:${plainDay(day)}`, `DTEND;VALUE=DATE:${plainDay(next)}`);
    } else {
      const from = Date.parse(`${day}T${startsAt}:00Z`) - hongKongHours * 60 * milliseconds;
      lines.push(`DTSTART:${digits(from)}`);
      if (minutes) lines.push(`DTEND:${digits(from + minutes * milliseconds)}`);
    }
    lines.push(`SUMMARY:${escaped(title)}`);
    if (note) lines.push(`DESCRIPTION:${escaped(note)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR", "");
  return lines.map(folded).join("\r\n");
}
