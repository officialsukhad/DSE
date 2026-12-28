"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { PlanSettings } from "../../contracts/planner";
import commerce from "../commerce/commerce.module.css";
import { Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { FocusTimerPanel } from "./focus-timer-panel";
import { studySession, studyTimer, type PendingSession } from "./planner-store";

/** Counts study time and sends it once. A session that could not be saved stays, with the same identifier, until it is. */
export function StudyTimer({ settings }: { settings: PlanSettings }) {
  const t = useTranslations("planner");
  const s = useTranslations("shared.timer");
  const timer = useStore(studyTimer);
  const { entry, pending } = useStore(studySession);
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [said, setSaid] = useState("");
  const isUsed = timer.phase !== "ready" || pending !== null;
  useEffect(() => {
    if (!isUsed) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isUsed]);

  const save = async (session: PendingSession) => {
    setSaid("");
    const result = await send({ method: "POST", path: "/study-sessions", body: session, isKeyed: true });
    if (!result?.ok) return;
    studySession.set({ entry: null, pending: null });
    setSaid(t("sessionSaved", { count: Math.floor(session.seconds / 60) }));
  };
  const drop = () => studySession.set({ entry, pending: null });
  return (
    <Section title={t("timerTitle")}>
      <p>{entry ? t("studying", { title: entry.title }) : t("studyingAnything")}</p>
      {entry && timer.phase === "ready" && !pending && (
        <div>
          <Button onPress={() => studySession.set({ entry: null, pending: null })}>{t("studyOther")}</Button>
        </div>
      )}
      {pending ? (
        <div className={commerce.box}>
          <p>{t("sessionWaiting", { count: Math.floor(pending.seconds / 60) })}</p>
          <FormProblem failure={failure} waitSeconds={waitSeconds} />
          {failure?.code === "VALIDATION_FAILED" && <p>{t("sessionClock")}</p>}
          <div className={commerce.row}>
            <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void save(pending)}>
              {t("saveSession")}
            </Button>
            <Button isDisabled={isPending} onPress={drop}>
              {t("dropSession")}
            </Button>
          </div>
        </div>
      ) : (
        <FocusTimerPanel
          timer={studyTimer}
          studyMinutes={settings.sessionMinutes}
          breakMinutes={settings.breakMinutes}
          labels={{ name: s("name"), study: s("study"), break: s("break"), start: s("start"), pause: s("pause"), goOn: s("goOn"), finish: s("finish"), studyOver: s("studyOver"), breakOver: s("breakOver"), tooShort: s("tooShort") }}
          onFinish={({ seconds, endedAt }) => {
            const session = { id: crypto.randomUUID() as string, entryId: entry?.id ?? null, subject: entry?.subject ?? null, endedAt, seconds };
            studySession.set({ entry, pending: session });
            studyTimer.reset();
            void save(session);
          }}
        />
      )}
      <p role="status">{said}</p>
    </Section>
  );
}
