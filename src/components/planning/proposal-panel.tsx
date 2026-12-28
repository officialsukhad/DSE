"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { planProposalSchema, type PlanProposal } from "../../contracts/planner";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { shortDay } from "./days";
import styles from "./planner.module.css";

type ProposalPanelProps = {
  kind: "plan" | "catchUp";
  version: number;
  onAccepted: () => void;
  /** The plan changed since, so its version must be read again. */
  onOutdated: () => void;
  onClose: () => void;
};

/** A plan to look at. Nothing is saved before "Accept", and what does not fit is said first. */
export function ProposalPanel({ kind, version, onAccepted, onOutdated, onClose }: ProposalPanelProps) {
  const t = useTranslations("planner");
  const [proposal, setProposal] = useState<PlanProposal | null>(null);
  const [isTooOld, setIsTooOld] = useState(false);
  const asking = useRequest();
  const accepting = useRequest();
  const title = useRef<HTMLHeadingElement>(null);
  const { send } = asking;
  const ask = async () => {
    setIsTooOld(false);
    setProposal(null);
    const result = await send({ method: "POST", path: "/study-plan/proposals", body: { kind, version }, reply: planProposalSchema, isKeyed: true });
    if (result?.ok) setProposal(result.data);
    else if (result?.failure.code === "CONFLICT") {
      setIsTooOld(true);
      onOutdated();
    }
  };
  const first = useRef(ask);
  const askOnce = useCallback(() => void first.current(), []);
  useEffect(() => {
    title.current?.focus();
    askOnce();
  }, [askOnce]);
  const accept = async () => {
    const result = await accepting.send({ method: "POST", path: `/study-plan/proposals/${encodeURIComponent(proposal!.id)}/accept`, body: { version }, isKeyed: true });
    if (!result) return;
    if (result.ok) return onAccepted();
    if (!["CONFLICT", "NOT_FOUND"].includes(result.failure.code)) return;
    accepting.setFailure(null);
    setProposal(null);
    setIsTooOld(true);
    onOutdated();
  };
  return (
    <section className={commerce.box} aria-labelledby="proposal-title">
      <h2 id="proposal-title" ref={title} tabIndex={-1} className={styles.panelTitle}>
        {t(kind === "plan" ? "proposalTitle" : "catchUpTitle")}
      </h2>
      {asking.isPending && <p role="status">{t("working")}</p>}
      {isTooOld ? <p role="alert">{t("tooOld")}</p> : <FormProblem failure={asking.failure} waitSeconds={asking.waitSeconds} />}
      {proposal && <ProposalWords proposal={proposal} />}
      <FormProblem failure={accepting.failure} waitSeconds={accepting.waitSeconds} />
      <div className={commerce.row}>
        {proposal ? (
          !isUnchanged(proposal) && (
            <Button variant="primary" isBusy={accepting.isPending} isDisabled={accepting.waitSeconds > 0} onPress={() => void accept()}>
              {t("accept")}
            </Button>
          )
        ) : (
          <Button variant="primary" isBusy={asking.isPending} isDisabled={asking.waitSeconds > 0} onPress={() => void ask()}>
            {t("askAgain")}
          </Button>
        )}
        <Button variant="outline" onPress={onClose}>
          {t("leave")}
        </Button>
      </div>
    </section>
  );
}

const isUnchanged = ({ added, moved, removed }: PlanProposal) => added.length + moved.length + removed.length === 0;

function ProposalWords({ proposal }: { proposal: PlanProposal }) {
  const t = useTranslations("planner");
  const locale = useLocale();
  const { to, added, moved, removed, kept, overloadedDays, notPlaced } = proposal;
  const on = (day: string) => shortDay(locale, day);
  const lists = [
    { key: "added", items: added.map(({ day, startsAt, title, minutes, reason }) => `${on(day)}${startsAt ? ` ${startsAt}` : ""}: ${title} (${t("minutes", { count: minutes })}). ${t(`reasons.${reason}`)}`) },
    { key: "movedList", items: moved.map(({ title, from, to: day }) => t("movedLine", { title, from: on(from), to: on(day) })) },
    { key: "removedList", items: removed.map(({ title, day }) => `${on(day)}: ${title}`) },
  ] as const;
  return (
    <>
      {overloadedDays.length + notPlaced.length > 0 && (
        <div className={`${commerce.box} ${commerce.warning}`}>
          <strong>{t("doesNotFit")}</strong>
          <ul className={commerce.plain}>
            {notPlaced.map(({ title, minutes, dueOn }, index) => (
              <li key={`n${index}`}>{t(dueOn ? "notPlacedDue" : "notPlaced", { title, count: minutes, day: dueOn ? on(dueOn) : "" })}</li>
            ))}
            {overloadedDays.map(({ day, plannedMinutes, availableMinutes }) => (
              <li key={day}>{t("overloaded", { day: on(day), planned: plannedMinutes, available: availableMinutes })}</li>
            ))}
          </ul>
          <p>{t("doesNotFitHelp")}</p>
        </div>
      )}
      {isUnchanged(proposal) ? (
        <p>{t("nothingToChange")}</p>
      ) : (
        <>
          <p>{t("reaches", { day: on(to), count: kept })}</p>
          {lists.map(
            ({ key, items }) =>
              items.length > 0 && (
                <details key={key} open={items.length <= 12}>
                  <summary>{t(key, { count: items.length })}</summary>
                  <ul className={commerce.plain}>
                    {items.map((text, index) => (
                      <li key={index}>{text}</li>
                    ))}
                  </ul>
                </details>
              ),
          )}
        </>
      )}
    </>
  );
}
