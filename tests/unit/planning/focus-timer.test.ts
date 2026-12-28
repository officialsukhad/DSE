import { expect, it } from "vitest";
import { advance, left, mostSeconds, pause, readyTimer, sessionOf, start } from "@/components/planning/focus-timer";
import { tiltOf } from "@/components/controls/use-tilt-drag";

const minute = 60_000;
const lengths = { studyMinutes: 30, breakMinutes: 5 };
const at = 1_800_000_000_000;

it("counts only the time that it runs", () => {
  const paused = pause(start(readyTimer, at), at + 10 * minute);
  expect(left(paused, at + 60 * minute, lengths)).toBe(20 * minute);
  const again = start(paused, at + 60 * minute);
  expect(sessionOf(again, at + 65 * minute)).toEqual({ seconds: 900, endedAt: new Date(at + 65 * minute).toISOString() });
  expect(sessionOf(pause(again, at + 65 * minute), at + 90 * minute)).toEqual({ seconds: 900, endedAt: new Date(at + 65 * minute).toISOString() });
});
it("never counts a break, nor the time after it was forgotten", () => {
  const inBreak = advance(start(readyTimer, at), at + 31 * minute, lengths);
  expect(inBreak).toMatchObject({ phase: "break", isRunning: true });
  expect(sessionOf(inBreak, at + 33 * minute)).toEqual({ seconds: 1800, endedAt: new Date(at + 30 * minute).toISOString() });
  const waiting = advance(inBreak, at + 300 * minute, lengths);
  expect(waiting).toMatchObject({ phase: "study", isRunning: false });
  expect(sessionOf(waiting, at + 400 * minute)?.seconds).toBe(1800);
});
it("stops by itself without a break", () => {
  expect(advance(start(readyTimer, at), at + 500 * minute, { studyMinutes: 30, breakMinutes: 0 })).toMatchObject({ isRunning: false, studied: 30 * minute });
});
it("gives no session below a minute, and none longer than the server takes", () => {
  expect(sessionOf(start(readyTimer, at), at + 59_000)).toBeNull();
  expect(sessionOf(start(readyTimer, at), at + 600 * minute)?.seconds).toBe(mostSeconds);
});
it("leans a little, and never more", () => {
  expect(tiltOf(0)).toBe(0);
  expect(tiltOf(50)).toBe(6);
  expect(tiltOf(-50)).toBe(-6);
});
