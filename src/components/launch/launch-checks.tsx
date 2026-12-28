"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { launchChecks, launchCheckSchema, launchChecksResponseSchema, saveCheckRequestSchema, type LaunchCheck } from "../../contracts/launch";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { Said, Section, StateBadge } from "../commerce/parts";
import { Reading } from "../migration/parts";
import { Action } from "../operations/action";

const looks = { notYet: undefined, passed: "good", failed: "wait" } as const;

/** What has to be true first. A person says so, with the proof. */
export function LaunchChecks({ onSaved }: { onSaved: () => void }) {
  const t = useTranslations("launch");
  const { data, failure, reload, set } = useOwn("/launch-checks", launchChecksResponseSchema);
  const saved = (next: LaunchCheck) => {
    if (data) set({ items: data.items.map((old) => (old.key === next.key ? next : old)) });
    onSaved();
  };
  return (
    <Section title={t("checks")}>
      <p>{t("checksIntro")}</p>
      {!data && <Reading failure={failure} reload={reload} />}
      {data &&
        (["pilot", "open"] as const).map((stage) => {
          const items = data.items.filter(({ key }) => launchChecks[key] === stage);
          return (
            <div key={stage} className={commerce.stack}>
              <h3>{t(`checksOf.${stage}`)}</h3>
              <p className={commerce.note}>{t("passedOf", { passed: items.filter(({ state }) => state === "passed").length, total: items.length })}</p>
              <ul aria-label={t(`checksOf.${stage}`)} className={commerce.list}>
                {items.map((check) => (
                  <Check key={check.key} check={check} onSaved={saved} reload={() => void reload()} />
                ))}
              </ul>
            </div>
          );
        })}
    </Section>
  );
}

/** One check as it stands, also in the record of a release. */
export function CheckState({ check: { key, state, evidence, byName, at } }: { check: LaunchCheck }) {
  const t = useTranslations("launch");
  const locale = useLocale();
  return (
    <>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>{t(`check.${key}`)}</span>
        <StateBadge look={looks[state]}>{t(`checkStates.${state}`)}</StateBadge>
      </div>
      {evidence && <p className={commerce.words}>{evidence}</p>}
      {at && <p className={commerce.note}>{[byName, shownMoment(locale, at)].filter(Boolean).join(", ")}</p>}
    </>
  );
}

function Check({ check, onSaved, reload }: { check: LaunchCheck; onSaved: (next: LaunchCheck) => void; reload: () => void }) {
  const t = useTranslations("launch");
  const [said, setSaid] = useState("");
  const { key, version } = check;
  return (
    <li className={commerce.item}>
      <CheckState check={check} />
      <p className={commerce.note}>{t(`checkHelp.${key}`)}</p>
      <Said>{said}</Said>
      <Action
        id={`check ${key}`}
        label={t("saveCheck")}
        named={t(`check.${key}`)}
        fields={[
          { name: "state", label: t("result"), kind: "choice", options: (["passed", "failed"] as const).map((id) => ({ id, label: t(`checkStates.${id}`) })) },
          { name: "evidence", label: t("evidence"), help: t("evidenceHelp"), kind: "long", max: 2000 },
        ]}
        schema={saveCheckRequestSchema}
        reply={launchCheckSchema}
        call={({ state, evidence }) => ({ method: "PUT", path: `/launch-checks/${key}`, body: { version, state, evidence } })}
        onDone={(next) => {
          onSaved(next);
          setSaid(t("checkSaved"));
        }}
        onOutdated={reload}
      />
    </li>
  );
}
