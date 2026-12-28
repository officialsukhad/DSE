"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { aiReportsResponseSchema, aiSettingsSchema, finishAiReportRequestSchema, managedAiSchema, type ManagedAi } from "../../contracts/assistant";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { ListOfPages, Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { Action, type ActionField } from "../operations/action";
import { centsTyped, wholeNumber } from "../operations/errors";
import { StateMessage } from "../states/state-message";
import { assistantResource } from "./assistant";

/** What AI may do, what it may cost, and the answers that a person has to look at. */
export function AiSettings() {
  const t = useTranslations("aiSettings");
  const all = useTranslations();
  const { data, failure, reload, set } = useOwn("/managed-ai", managedAiSchema);
  const [said, setSaid] = useState("");
  if (!data) {
    if (!failure) return <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
    return (
      <StateMessage
        kind="error"
        {...failureWording(all, failure)}
        actions={
          <Button variant="outline" onPress={() => void reload()}>
            {all("action.tryAgain")}
          </Button>
        }
      />
    );
  }
  return (
    <div className={commerce.stack}>
      <Said>{said}</Said>
      <Now ai={data} />
      <Change
        ai={data}
        onSaved={(saved) => {
          set(saved);
          setSaid(t("saved"));
          void assistantResource.load();
        }}
        reload={() => void reload()}
      />
      <Reports />
    </div>
  );
}

function Now({ ai }: { ai: ManagedAi }) {
  const t = useTranslations("aiSettings");
  const locale = useLocale();
  const { provider, canTurnOn, tutorOn, draftsOn, messagesPerDay, draftsPerDay, monthlyLimitCents, keepDays, spentCents, spentAsOf, isPausedByFailures, answered, failed, ratedWrong } = ai;
  return (
    <Section title={t("now")}>
      <p className={commerce.row}>
        <StateBadge look={tutorOn ? "good" : undefined}>{t(tutorOn ? "tutorIsOn" : "tutorIsOff")}</StateBadge>
        <StateBadge look={draftsOn ? "good" : undefined}>{t(draftsOn ? "draftsAreOn" : "draftsAreOff")}</StateBadge>
      </p>
      <p>
        {t(`provider.${provider}`)} {!canTurnOn && t("cannotTurnOn")}
      </p>
      {isPausedByFailures && <p className={commerce.warning}>{t("pausedByFailures")}</p>}
      <ul className={commerce.plain}>
        <li>{t("messages", { count: messagesPerDay })}</li>
        <li>{t("drafts", { count: draftsPerDay })}</li>
        <li>{t("limit", { amount: shownCents(locale, monthlyLimitCents) })}</li>
        <li>{spentCents === null ? t("spentUnknown") : t("spent", { amount: shownCents(locale, spentCents), time: spentAsOf ? shownMoment(locale, spentAsOf) : t("noTime") })}</li>
        <li>{t("keep", { count: keepDays })}</li>
        <li>{t("figures", { answered, failed, wrong: ratedWrong })}</li>
      </ul>
    </Section>
  );
}

function Change({ ai, onSaved, reload }: { ai: ManagedAi; onSaved: (ai: ManagedAi) => void; reload: () => void }) {
  const t = useTranslations("aiSettings");
  const { version, tutorOn, draftsOn, messagesPerDay, draftsPerDay, monthlyLimitCents, keepDays, canTurnOn } = ai;
  const fields: ActionField[] = [
    // What cannot be turned on has no switch. What is on can always be turned off.
    ...(canTurnOn || tutorOn ? [{ name: "tutorOn", label: t("tutorOn"), kind: "yesNo" as const }] : []),
    ...(canTurnOn || draftsOn ? [{ name: "draftsOn", label: t("draftsOn"), kind: "yesNo" as const }] : []),
    { name: "messagesPerDay", label: t("messagesPerDay"), help: t("upTo", { count: 200 }), kind: "number" },
    { name: "draftsPerDay", label: t("draftsPerDay"), help: t("upTo", { count: 100 }), kind: "number" },
    { name: "monthlyLimitCents", label: t("monthlyLimit"), help: t("monthlyHelp"), kind: "money" },
    { name: "keepDays", label: t("keepDays"), help: t("keepHelp"), kind: "number" },
  ];
  return (
    <Action
      id="ai settings"
      label={t("change")}
      intro={t("changeHelp")}
      isHeld
      fields={fields}
      start={{ tutorOn: tutorOn ? "yes" : "no", draftsOn: draftsOn ? "yes" : "no", messagesPerDay: String(messagesPerDay), draftsPerDay: String(draftsPerDay), monthlyLimitCents: (monthlyLimitCents / 100).toFixed(2), keepDays: String(keepDays) }}
      schema={aiSettingsSchema}
      reply={managedAiSchema}
      call={(typed) => ({
        method: "PUT",
        path: "/managed-ai",
        body: {
          version,
          tutorOn: typed.tutorOn === "yes",
          draftsOn: typed.draftsOn === "yes",
          messagesPerDay: wholeNumber(typed.messagesPerDay ?? ""),
          draftsPerDay: wholeNumber(typed.draftsPerDay ?? ""),
          monthlyLimitCents: centsTyped(typed.monthlyLimitCents ?? ""),
          keepDays: wholeNumber(typed.keepDays ?? ""),
        },
      })}
      onDone={onSaved}
      onOutdated={reload}
      explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("cannotTurnOn") : undefined)}
    />
  );
}

type Report = (typeof aiReportsResponseSchema)["_output"]["items"][number];

function Reports() {
  const t = useTranslations("aiSettings");
  const all = useTranslations("ai");
  const locale = useLocale();
  const pages = useOwnPages<Report>("/managed-ai/reports", aiReportsResponseSchema);
  const [said, setSaid] = useState("");
  return (
    <Section title={t("reports")}>
      <p className={commerce.note}>{t("reportsHelp")}</p>
      <Said>{said}</Said>
      <ListOfPages pages={pages} label={t("reports")} empty={t("noReports")}>
        {({ id, at, why, question, answer, isDone }) => (
          <li key={id} className={commerce.item}>
            <p className={commerce.row}>
              <strong>{t(`why.${why}`)}</strong>
              {isDone && <StateBadge look="good">{t("isDone")}</StateBadge>}
              <span className={commerce.note}>{shownMoment(locale, at)}</span>
            </p>
            <strong>{t("asked")}</strong>
            <p className={commerce.words}>{question}</p>
            <strong>{t("answered")}</strong>
            <p className={commerce.note}>{all("isAi")}</p>
            <p className={commerce.words}>{answer}</p>
            {!isDone && (
              <Action
                id={`ai report ${id}`}
                label={t("done")}
                named={shownMoment(locale, at)}
                fields={[{ name: "note", label: t("note"), help: t("noteHelp"), kind: "long", max: 1000 }]}
                schema={finishAiReportRequestSchema}
                call={({ note }) => ({ path: `/managed-ai/reports/${encodeURIComponent(id)}/done`, body: { note } })}
                onDone={() => {
                  setSaid(t("doneSaid"));
                  void pages.reload();
                }}
                onOutdated={() => void pages.reload()}
              />
            )}
          </li>
        )}
      </ListOfPages>
    </Section>
  );
}
