"use client";

import { useEffect, useState } from "react";
import { Button } from "../controls/button";
import { shownTime } from "../learning/time";
import type { Store } from "../identity/store";
import { useStore } from "../identity/store";
import styles from "./focus-timer.module.css";
import { advance, left, pause, sessionOf, start, type FocusTimer, type Lengths } from "./focus-timer";

type FocusTimerPanelProps = Lengths & {
  /** Outside this page, so that the timer goes on while the student works on another one. */
  timer: Store<FocusTimer>;
  labels: Record<"name" | "study" | "break" | "start" | "pause" | "goOn" | "finish" | "studyOver" | "breakOver" | "tooShort", string>;
  isBusy?: boolean;
  onFinish: (session: { seconds: number; endedAt: string }) => void;
};

/** Counts study time and breaks. Only a change of phase is read out, never each second. */
export function FocusTimerPanel({ timer: store, labels, isBusy = false, onFinish, studyMinutes, breakMinutes }: FocusTimerPanelProps) {
  const timer = useStore(store);
  const [now, setNow] = useState(0);
  const [said, setSaid] = useState("");
  useEffect(() => {
    const tick = () => {
      const time = Date.now();
      const before = store.get();
      const after = advance(before, time, { studyMinutes, breakMinutes });
      if (after !== before) {
        store.set(after);
        setSaid(before.phase === "study" ? labels.studyOver : labels.breakOver);
      }
      setNow(time);
    };
    tick();
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
  }, [store, studyMinutes, breakMinutes, labels.studyOver, labels.breakOver]);

  const seconds = Math.ceil(left(timer, now, { studyMinutes, breakMinutes }) / 1000);
  const change = (to: (timer: FocusTimer, now: number) => FocusTimer) => {
    setSaid("");
    store.set(to(store.get(), Date.now()));
    setNow(Date.now());
  };
  const finish = () => {
    change(pause);
    const session = sessionOf(store.get(), Date.now());
    if (session) onFinish(session);
    else setSaid(labels.tooShort);
  };
  return (
    <section aria-label={labels.name} className={styles.panel} data-phase={timer.phase}>
      <p className={styles.phase}>{timer.phase === "break" ? labels.break : labels.study}</p>
      <p role="timer" className={styles.time}>
        {shownTime(Math.min(seconds, (timer.phase === "break" ? breakMinutes : studyMinutes) * 60))}
      </p>
      <div className={styles.buttons}>
        {timer.isRunning ? (
          <Button variant="outline" onPress={() => change(pause)}>
            {labels.pause}
          </Button>
        ) : (
          <Button variant="primary" onPress={() => change(start)}>
            {timer.phase === "ready" ? labels.start : labels.goOn}
          </Button>
        )}
        {timer.phase !== "ready" && (
          <Button variant="outline" isBusy={isBusy} onPress={finish}>
            {labels.finish}
          </Button>
        )}
      </div>
      <p role="status" className={styles.said}>
        {said}
      </p>
    </section>
  );
}
