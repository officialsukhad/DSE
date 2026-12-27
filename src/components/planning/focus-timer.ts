/** The study timer, as a plain value. Every change is given the time now, so that it can be tested and never counts a break. */
export type FocusTimer = {
  phase: "ready" | "study" | "break";
  isRunning: boolean;
  /** Milliseconds counted before the last start of this phase. */
  counted: number;
  startedAt: number;
  /** Milliseconds of finished study phases of this session. */
  studied: number;
  /** When the last study ended. */
  studyEndedAt: number;
};
export const readyTimer: FocusTimer = { phase: "ready", isRunning: false, counted: 0, startedAt: 0, studied: 0, studyEndedAt: 0 };

const elapsed = ({ isRunning, counted, startedAt }: FocusTimer, now: number) => counted + (isRunning ? Math.max(0, now - startedAt) : 0);
/** The longest session that the server takes. */
export const mostSeconds = 4 * 3600;

export const start = (timer: FocusTimer, now: number): FocusTimer =>
  timer.isRunning ? timer : { ...timer, phase: timer.phase === "ready" ? "study" : timer.phase, isRunning: true, startedAt: now };
export const pause = (timer: FocusTimer, now: number): FocusTimer =>
  timer.isRunning ? { ...timer, counted: elapsed(timer, now), isRunning: false, ...(timer.phase === "study" && { studyEndedAt: now }) } : timer;

/** Milliseconds left of this phase. Below zero once it is over. */
export const left = (timer: FocusTimer, now: number, lengths: Lengths) =>
  (timer.phase === "break" ? lengths.breakMinutes : lengths.studyMinutes) * 60_000 - elapsed(timer, now);
export type Lengths = { studyMinutes: number; breakMinutes: number };

/** Goes on to the break, or back to study, once a phase is over. Time after the end of a phase is not counted. */
export function advance(timer: FocusTimer, now: number, lengths: Lengths): FocusTimer {
  if (!timer.isRunning) return timer;
  const rest = left(timer, now, lengths);
  if (rest > 0) return timer;
  const endedAt = now + rest;
  if (timer.phase === "study") {
    const studied = timer.studied + lengths.studyMinutes * 60_000;
    return { phase: lengths.breakMinutes > 0 ? "break" : "study", isRunning: lengths.breakMinutes > 0, counted: 0, startedAt: endedAt, studied, studyEndedAt: endedAt };
  }
  // The student starts the next study by hand, so a timer that was forgotten counts nothing.
  return { ...timer, phase: "study", isRunning: false, counted: 0 };
}

/** What the session comes to. Null while it is less than the minute that the server takes. */
export function sessionOf(timer: FocusTimer, now: number): { seconds: number; endedAt: string } | null {
  const isStudying = timer.phase === "study";
  const seconds = Math.min(mostSeconds, Math.floor((timer.studied + (isStudying ? elapsed(timer, now) : 0)) / 1000));
  if (seconds < 60) return null;
  return { seconds, endedAt: new Date(isStudying && timer.isRunning ? now : timer.studyEndedAt).toISOString() };
}
