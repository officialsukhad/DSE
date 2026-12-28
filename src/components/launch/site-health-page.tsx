"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import {
  addDrillRequestSchema,
  alertActionRequestSchema,
  alertDrillRequestSchema,
  alertRecipientsRequestSchema,
  alertRecipientsSchema,
  alertSchema,
  alertsResponseSchema,
  drillKinds,
  drillSchema,
  drillsResponseSchema,
  limitRequestSchema,
  measureKeys,
  measures,
  measureSchema,
  siteHealthSchema,
  type Alert,
  type AlertRecipients,
  type Drill,
  type Measure,
} from "../../contracts/monitoring";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { hongKongToday, momentOf } from "../learning/time";
import { cleanWords } from "../learning/words";
import { Reading } from "../migration/parts";
import { Action, type ActionField } from "../operations/action";
import { errorsOfInput, errorsOfReply, wholeNumber } from "../operations/errors";
import { NeedsPermission } from "../publishing/staff-frame";
import { limitText, limitTyped, useMeasured } from "./measured";

/** E32. How the site is doing. A figure that nobody could read is said to be unknown, and never good. */
export function SiteHealthPage() {
  return (
    <NeedsPermission anyOf={["integration.manage"]}>
      <Health />
    </NeedsPermission>
  );
}

function Health() {
  const t = useTranslations("siteHealth");
  const alerts = useOwnPages<Alert>("/alerts", alertsResponseSchema);
  const [said, setSaid] = useState("");
  const again = (words: string) => {
    setSaid(words);
    void alerts.reload();
  };
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide>
      <Said>{said}</Said>
      <Section title={t("alerts")}>
        <ListOfPages pages={alerts} label={t("alerts")} empty={<p>{t("noAlerts")}</p>}>
          {(alert) => <OneAlert key={alert.id} alert={alert} onChanged={again} reload={() => void alerts.reload()} />}
        </ListOfPages>
      </Section>
      <Figures />
      <Recipients onDrilled={() => again(t("drilled"))} />
      <Drills />
    </PageFrame>
  );
}

function OneAlert({ alert: { id, version, measure, isDrill, state, value, limit, startedAt, endedAt, toldCount, seenBy, seenAt, note, actions }, onChanged, reload }: { alert: Alert; onChanged: (words: string) => void; reload: () => void }) {
  const t = useTranslations("siteHealth");
  const locale = useLocale();
  const measured = useMeasured();
  const name = `${t(`measures.${measure}`)}, ${shownMoment(locale, startedAt)}`;
  const path: `/${string}` = `/alerts/${encodeURIComponent(id)}/actions`;
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>
          {isDrill && `${t("isDrill")}: `}
          {t(`measures.${measure}`)}
        </span>
        <StateBadge look={state === "closed" ? "good" : "wait"}>{t(`alertStates.${state}`)}</StateBadge>
      </div>
      <p>{value === null ? t("silent") : t("reached", { value: measured(measure, value), limit: measured(measure, limit) })}</p>
      <p className={commerce.note}>
        {[t("since", { time: shownMoment(locale, startedAt) }), endedAt ? t("ended", { time: shownMoment(locale, endedAt) }) : t("goesOn"), t("told", { count: toldCount }), seenAt && t("seen", { name: seenBy ?? t("someone"), time: shownMoment(locale, seenAt) })].filter(Boolean).join(" · ")}
      </p>
      {note && <p className={commerce.words}>{note}</p>}
      <div className={commerce.row}>
        {actions.includes("see") && (
          <Action id={`see ${id}`} label={t("see")} named={name} schema={alertActionRequestSchema} reply={alertSchema} call={() => ({ path, body: { action: "see", version } })} onDone={() => onChanged(t("nowSeen"))} onOutdated={reload} />
        )}
        {actions.includes("close") && (
          <Action
            id={`close ${id}`}
            label={t("close")}
            named={name}
            fields={[{ name: "note", label: t("closeNote"), help: t("noNames"), kind: "long", max: 1000 }]}
            schema={alertActionRequestSchema}
            reply={alertSchema}
            call={(typed) => ({ path, body: { action: "close", version, note: typed.note } })}
            onDone={() => onChanged(t("nowClosed"))}
            onOutdated={reload}
          />
        )}
      </div>
    </li>
  );
}

function Figures() {
  const t = useTranslations("siteHealth");
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn("/site-health", siteHealthSchema);
  return (
    <Section title={t("figures")}>
      {!data && <Reading failure={failure} reload={reload} />}
      {data && (
        <>
          <p className={commerce.note}>
            {t("asOf", { time: shownMoment(locale, data.at) })}
            {data.release && ` · ${t("release", { version: data.release.slice(0, 7) })}`}
          </p>
          <ul aria-label={t("figures")} className={commerce.list}>
            {data.measures.map((one) => (
              <Figure key={one.key} measure={one} onChanged={(next) => set({ ...data, measures: data.measures.map((old) => (old.key === next.key ? next : old)) })} reload={() => void reload()} />
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

const looks = { good: "good", over: "wait", unknown: undefined } as const;

function Figure({ measure: { key, version, value, limit, state, highest, measuredAt }, onChanged, reload }: { measure: Measure; onChanged: (next: Measure) => void; reload: () => void }) {
  const t = useTranslations("siteHealth");
  const locale = useLocale();
  const measured = useMeasured();
  const [said, setSaid] = useState("");
  const { unit } = measures[key];
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>{t(`measures.${key}`)}</span>
        <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
      </div>
      <p>
        <strong>{value === null ? t("unknown") : measured(key, value)}</strong> · {t("limit", { limit: measured(key, limit) })}
      </p>
      <p className={commerce.note}>
        {[t(`measureHelp.${key}`), highest !== null && t("highest", { value: measured(key, highest) }), measuredAt ? t("measured", { time: shownMoment(locale, measuredAt) }) : t("neverMeasured")].filter(Boolean).join(" ")}
      </p>
      <Said>{said}</Said>
      <Action
        id={`limit ${key}`}
        label={t("changeLimit")}
        named={t(`measures.${key}`)}
        fields={[
          { name: "limit", label: t(`limitIn.${unit}`), kind: unit === "cents" || unit === "hundredthsOfPercent" ? "money" : "number", max: 12 },
          { name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 },
        ]}
        start={{ limit: limitText(unit, limit) }}
        schema={limitRequestSchema}
        reply={measureSchema}
        call={(typed) => ({ method: "PUT", path: `/site-health/limits/${key}`, body: { version, limit: limitTyped(unit, typed.limit!), reason: typed.reason } })}
        onDone={(next) => {
          onChanged(next);
          setSaid(t("limitSaved"));
        }}
        onOutdated={reload}
      />
    </li>
  );
}

function Recipients({ onDrilled }: { onDrilled: () => void }) {
  const t = useTranslations("siteHealth");
  const { data, failure, reload, set } = useOwn("/alert-recipients", alertRecipientsSchema);
  return (
    <Section title={t("recipients")}>
      <p>{t("recipientsIntro")}</p>
      {data ? <Chosen key={data.version} recipients={data} onSaved={set} reload={() => void reload()} /> : <Reading failure={failure} reload={reload} />}
      <Action
        id="alert drill"
        label={t("drillAlert")}
        intro={t("drillAlertHelp")}
        fields={[{ name: "measure", label: t("figure"), kind: "choice", options: measureKeys.map((id) => ({ id, label: t(`measures.${id}`) })) }]}
        schema={alertDrillRequestSchema}
        reply={alertSchema}
        call={({ measure }) => ({ path: "/alerts/drill", body: { measure } })}
        onDone={onDrilled}
      />
    </Section>
  );
}

function Chosen({ recipients: { version, people }, onSaved, reload }: { recipients: AlertRecipients; onSaved: (next: AlertRecipients) => void; reload: () => void }) {
  const t = useTranslations("siteHealth");
  const all = useTranslations();
  const { values, change, reset } = useFormDraft<{ toldIds: string[]; reason: string }>("alert recipients", { toldIds: people.filter(({ isTold }) => isTold).map(({ id }) => id), reason: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const save = async () => {
    const body = { version, toldIds: values.toldIds, reason: cleanWords(values.reason) };
    const checked = alertRecipientsRequestSchema.safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    setErrors(wrong);
    if (!checked.success) return;
    const result = await request.send({ method: "PUT", path: "/alert-recipients", body, reply: alertRecipientsSchema });
    if (result?.ok) {
      reset();
      onSaved(result.data);
    } else if (result?.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    else if (result?.failure.code === "CONFLICT") reload();
  };
  return (
    <SaveForm request={request} errors={errors} onSave={() => void save()}>
      <CheckboxGroup name="toldIds" label={t("whoIsTold")} help={t("atLeastOne")} options={people.map(({ id, name }) => ({ id, label: name }))} value={values.toldIds} onChange={(toldIds) => change({ toldIds })} />
      <TextField name="reason" label={t("reason")} help={t("reasonHelp")} maxLength={500} value={values.reason} onChange={(reason) => change({ reason })} />
    </SaveForm>
  );
}

const numbersOf = { restore: ["minutesToReturn", "minutesOfLoss"], rollback: ["minutesToReturn"], load: ["learners"], alert: [], providerOutage: [], support: [] } as const satisfies Record<Drill["kind"], readonly ("minutesToReturn" | "minutesOfLoss" | "learners")[]>;

/** What people rehearsed. A record is never changed: a mistake gets a new one. */
function Drills() {
  const t = useTranslations("siteHealth");
  const all = useTranslations("shared");
  const locale = useLocale();
  const drills = useOwnPages<Drill>("/drills", drillsResponseSchema);
  const [kind, setKind] = useState<Drill["kind"] | null>(null);
  const [said, setSaid] = useState("");
  const numbers = kind ? numbersOf[kind] : [];
  const fields: ActionField[] = [
    { name: "ranOn", label: t("ranOn"), kind: "date" },
    ...numbers.map((name) => ({ name, label: t(name), kind: "number" as const, max: 6 })),
    { name: "hasPassed", label: t("result"), kind: "choice", options: [{ id: "passed", label: t("passed") }, { id: "failed", label: t("failed") }] },
    { name: "note", label: t("drillNote"), help: t("noNames"), kind: "long", max: 2000 },
  ];
  return (
    <Section title={t("drills")}>
      <p>{t("drillsIntro")}</p>
      <Said>{said}</Said>
      <div className={commerce.filters}>
        <Select label={t("addDrill")} placeholder={all("choose")} options={drillKinds.map((id) => ({ id, label: t(`drillKinds.${id}`) }))} value={kind} onChange={(id) => setKind(drillKinds.find((one) => one === id) ?? null)} />
      </div>
      {kind && (
        <Action
          key={kind}
          id={`drill ${kind}`}
          label={t("saveDrill")}
          named={t(`drillKinds.${kind}`)}
          intro={t("drillGoal")}
          fields={fields}
          start={{ ranOn: hongKongToday() }}
          isOpenAtOnce
          onClose={() => setKind(null)}
          misfit={t("drillMisfit")}
          schema={addDrillRequestSchema}
          reply={drillSchema}
          call={(typed) => ({
            path: "/drills",
            body: { kind, ranOn: typed.ranOn, hasPassed: typed.hasPassed === "passed", note: typed.note, ...Object.fromEntries((["minutesToReturn", "minutesOfLoss", "learners"] as const).map((name) => [name, typed[name] === undefined ? null : wholeNumber(typed[name])])) },
          })}
          onDone={() => {
            setKind(null);
            setSaid(t("drillSaved"));
            void drills.reload();
          }}
        />
      )}
      <ListOfPages pages={drills} label={t("drills")} empty={<p>{t("noDrills")}</p>}>
        {({ id, kind: ran, ranOn, hasPassed, minutesToReturn, minutesOfLoss, learners, note, byName, release }) => (
          <li key={id} className={commerce.item}>
            <div className={commerce.itemHead}>
              <span className={commerce.name}>
                {t(`drillKinds.${ran}`)}, {shownDay(locale, momentOf(ranOn))}
              </span>
              <StateBadge look={hasPassed ? "good" : "wait"}>{t(hasPassed ? "passed" : "failed")}</StateBadge>
            </div>
            <p>{[minutesToReturn !== null && t("wasBack", { count: minutesToReturn }), minutesOfLoss !== null && t("wasLost", { count: minutesOfLoss }), learners !== null && t("atOnce", { count: learners })].filter(Boolean).join(" · ")}</p>
            <p className={commerce.words}>{note}</p>
            <p className={commerce.note}>{[byName, release && t("release", { version: release.slice(0, 7) })].filter(Boolean).join(" · ")}</p>
          </li>
        )}
      </ListOfPages>
    </Section>
  );
}
