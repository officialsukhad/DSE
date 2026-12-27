"use client";

import { useLocale, useTranslations } from "next-intl";
import type { AssistantOptions } from "../../contracts/assistant";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";

/** Says on every AI page that it is AI and can be wrong, and why it does not answer now. */
export function AiNotice({ options, use }: { options: AssistantOptions; use: "tutor" | "drafts" }) {
  const t = useTranslations("ai");
  const locale = useLocale();
  const { state, resetsAt } = options[use];
  const left = use === "tutor" ? options.tutor.messagesLeft : options.drafts.draftsLeft;
  const isPaused = use === "tutor" && options.isPausedForTest;
  return (
    <>
      <div className={commerce.box}>
        <strong>{t("isAi")}</strong>
        <p>{t(`check.${use}`)}</p>
        {options.isSimulated && <p>{t("simulated")}</p>}
      </div>
      <div role="status">
        {isPaused ? (
          <p className={`${commerce.box} ${commerce.warning}`}>{t("paused")}</p>
        ) : state === "busy" ? (
          <p className={`${commerce.box} ${commerce.warning}`}>{t("busy")}</p>
        ) : state === "limitReached" ? (
          <p className={`${commerce.box} ${commerce.warning}`}>{resetsAt ? t("limitUntil", { time: shownMoment(locale, resetsAt) }) : t("limit")}</p>
        ) : (
          <p className={commerce.note}>{t(`left.${use}`, { count: left })}</p>
        )}
      </div>
    </>
  );
}

export const mayAsk = (options: AssistantOptions, use: "tutor" | "drafts") => options[use].state === "ready" && !(use === "tutor" && options.isPausedForTest);
