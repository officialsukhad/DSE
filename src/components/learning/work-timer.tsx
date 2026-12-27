"use client";

import { useTranslations } from "next-intl";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { useStore } from "../identity/store";
import { spokenMinutes, useSecondsLeft } from "./clock";
import type { DraftKeeper } from "./draft-keeper";
import exam from "./exam.module.css";
import { shownTime } from "./time";

/** A timer for practice. It stops nothing, and only this tab knows about it. */
export function WorkTimer({ keeper, minutes }: { keeper: DraftKeeper; minutes: number }) {
  const t = useTranslations("work.timer");
  const { endsAt, left: rest } = useStore(keeper.timer);
  const whole = minutes * 60;
  const running = useSecondsLeft(endsAt, 0);
  const left = running ?? rest ?? whole;
  const isRunning = endsAt !== null && left > 0;
  const spoken = spokenMinutes(isRunning ? left : null, whole);
  const start = () => keeper.timer.set({ endsAt: new Date(Date.now() + left * 1000).toISOString(), left: null });
  return (
    <div role="group" aria-label={t("title")} className={commerce.box}>
      <p role="timer" aria-live="off" className={exam.clock}>
        <span>{t("title")}</span> <strong>{shownTime(left)}</strong>
      </p>
      <p className={commerce.note}>{t("help")}</p>
      <p role="status" className={spoken !== null ? exam.spoken : undefined}>
        {left === 0 ? t("over") : spoken !== null && t("left", { count: spoken })}
      </p>
      <div className={commerce.row}>
        {left > 0 && (
          <Button variant="outline" onPress={() => (isRunning ? keeper.timer.set({ endsAt: null, left }) : start())}>
            {t(isRunning ? "pause" : left < whole ? "goOn" : "start")}
          </Button>
        )}
        {left < whole && <Button onPress={() => keeper.timer.set({ endsAt: null, left: null })}>{t("reset")}</Button>}
      </div>
    </div>
  );
}
