"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { addIssueRequestSchema, issueSeverities, issueStates, launchCheckKeys, launchIssueSchema, launchIssuesResponseSchema, saveIssueRequestSchema, type LaunchIssue } from "../../contracts/launch";
import { useOwnPages } from "../account/use-own-pages";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, Said, Section, StateBadge } from "../commerce/parts";
import { Select } from "../controls/select";
import { Action } from "../operations/action";

/** Faults found while trying. One that blocks the launch has to be put right and tried again. */
export function LaunchIssues({ onSaved }: { onSaved: () => void }) {
  const t = useTranslations("launch");
  const [state, setState] = useState<LaunchIssue["state"] | "all">("open");
  const [round, setRound] = useState(0);
  const [said, setSaid] = useState("");
  const severities = issueSeverities.map((id) => ({ id, label: t(`severities.${id}`) }));
  return (
    <Section title={t("issues")}>
      <p>{t("issuesIntro")}</p>
      <Said>{said}</Said>
      <Action
        id="add issue"
        label={t("addIssue")}
        intro={t("noNames")}
        fields={[
          { name: "title", label: t("issueTitle"), max: 200 },
          { name: "details", label: t("details"), help: t("detailsHelp"), kind: "long", max: 4000 },
          { name: "severity", label: t("severity"), kind: "choice", options: severities },
          { name: "check", label: t("ofCheck"), kind: "choice", isOptional: true, options: launchCheckKeys.map((id) => ({ id, label: t(`check.${id}`) })) },
        ]}
        schema={addIssueRequestSchema}
        reply={launchIssueSchema}
        call={({ title, details, severity, check }) => ({ path: "/launch-issues", body: { title, details, severity, check: check || null } })}
        onDone={({ number }) => {
          setSaid(t("issueAdded", { number }));
          setState("open");
          setRound(round + 1);
          onSaved();
        }}
      />
      <div className={commerce.filters}>
        <Select label={t("show")} placeholder={t("allIssues")} options={[{ id: "all", label: t("allIssues") }, ...issueStates.map((id) => ({ id, label: t(`issueStates.${id}`) }))]} value={state} onChange={(id) => setState(issueStates.find((one) => one === id) ?? "all")} />
      </div>
      <Issues key={`${state} ${round}`} state={state} severities={severities} onSaved={onSaved} />
    </Section>
  );
}

type Options = readonly { id: string; label: string }[];

function Issues({ state, severities, onSaved }: { state: LaunchIssue["state"] | "all"; severities: Options; onSaved: () => void }) {
  const t = useTranslations("launch");
  const pages = useOwnPages<LaunchIssue>(withQuery("/launch-issues", state === "all" ? {} : { state }), launchIssuesResponseSchema);
  return (
    <ListOfPages pages={pages} label={t("issues")} empty={<p>{t("noIssues")}</p>}>
      {(issue) => <Issue key={`${issue.id} ${issue.version}`} start={issue} severities={severities} onSaved={onSaved} reload={() => void pages.reload()} />}
    </ListOfPages>
  );
}

/** It stays in the list after a change, also when the list is of the open ones. */
function Issue({ start, severities, onSaved, reload }: { start: LaunchIssue; severities: Options; onSaved: () => void; reload: () => void }) {
  const t = useTranslations("launch");
  const locale = useLocale();
  const [issue, setIssue] = useState(start);
  const [said, setSaid] = useState("");
  const { id, version, number, title, details, severity, check, state, note, byName, updatedAt } = issue;
  const name = `#${number} ${title}`;
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>{name}</span>
        <StateBadge look={state === "open" || state === "fixed" ? "wait" : "good"}>{t(`issueStates.${state}`)}</StateBadge>
      </div>
      <p className={commerce.note}>{[t(`severities.${severity}`), check && t(`check.${check}`), byName, shownMoment(locale, updatedAt)].filter(Boolean).join(" · ")}</p>
      <p className={commerce.words}>{details}</p>
      {note && <p className={commerce.words}>{note}</p>}
      <Said>{said}</Said>
      <Action
        id={`issue ${id}`}
        label={t("changeIssue")}
        named={name}
        fields={[
          { name: "state", label: t("issueState"), kind: "choice", options: issueStates.map((one) => ({ id: one, label: t(`issueStates.${one}`) })) },
          { name: "severity", label: t("severity"), kind: "choice", options: severities },
          { name: "note", label: t("issueNote"), help: t("noNames"), kind: "long", max: 1000 },
        ]}
        start={{ state, severity }}
        misfit={t("mustBeFixed")}
        schema={saveIssueRequestSchema}
        reply={launchIssueSchema}
        call={(typed) => ({ method: "PUT", path: `/launch-issues/${encodeURIComponent(id)}`, body: { version, severity: typed.severity, state: typed.state, note: typed.note } })}
        onDone={(next) => {
          setIssue(next);
          setSaid(t("issueSaved"));
          onSaved();
        }}
        onOutdated={reload}
      />
    </li>
  );
}
