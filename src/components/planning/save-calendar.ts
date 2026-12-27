import { saveFile } from "../learning/save-file";
import { calendarFile, type CalendarEvent } from "./calendar-file";

/** Gives these days to the browser as a calendar file. */
export const saveCalendar = (fileName: string, title: string, events: readonly CalendarEvent[]) =>
  saveFile(`${fileName}.ics`, calendarFile(title, events, Date.now()), "text/calendar;charset=utf-8");
