import { useEffect, useState } from "react";

/** How far this computer's clock is from the server's, in milliseconds. */
export const clockDifference = (serverNow: string, receivedAt: number) => Date.parse(serverNow) - receivedAt;

/** Whole seconds until the server's end. Never below zero. */
export const secondsLeft = (endsAt: string, difference: number, now: number) => Math.max(0, Math.ceil((Date.parse(endsAt) - (now + difference)) / 1000));

/** Counts down to a moment of the server. Null without one. */
export function useSecondsLeft(endsAt: string | null, difference: number): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [endsAt, difference]);
  return endsAt === null ? null : secondsLeft(endsAt, difference, now);
}

const spokenAt = [600, 300, 60];
/** The moment that a screen reader hears about: the last one that has been reached. */
export const spokenMinutes = (seconds: number | null, startedWith: number): number | null => {
  if (seconds === null || seconds === 0) return null;
  const reached = spokenAt.filter((at) => seconds <= at && startedWith > at).at(-1);
  return reached === undefined ? null : reached / 60;
};
