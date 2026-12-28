"use client";

import { useLocale, useTranslations } from "next-intl";
import type { z } from "zod";
import { releaseActionRequestSchema, type ExamRelease } from "../../contracts/planner";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { StateBadge } from "../commerce/parts";
import { TextField } from "../controls/text-field";
import { Action } from "../operations/action";

export type Release = Omit<ExamRelease, "items">;

export function ReleaseState({ release: { state, updatedAt, note, number, year } }: { release: Release }) {
  const t = useTranslations("releases");
  const locale = useLocale();
  return (
    <>
      <p className={commerce.row}>
        <StateBadge look={state === "published" ? "good" : state === "inReview" ? "wait" : undefined}>{t(`state.${state}`)}</StateBadge>
        <span className={commerce.note}>
          {t("number", { year: String(year), number })} · {t("updated", { time: shownMoment(locale, updatedAt) })}
        </span>
      </p>
      {note && <p>{t("note", { note })}</p>}
    </>
  );
}

/** What the server lets this person do now. Nobody publishes what they entered themself. */
export function ReleaseActions<Reply>({ release, path, reply, isChanged, onDone, onOutdated }: { release: Release; path: `/${string}`; reply: z.ZodType<Reply>; isChanged: boolean; onDone: (release: Reply, said: string) => void; onOutdated: () => void }) {
  const t = useTranslations("releases");
  if (release.actions.length === 0) return <p className={commerce.note}>{t(release.state === "inReview" ? "waitsForOther" : "noActions")}</p>;
  return (
    <>
      {isChanged && <p className={commerce.note}>{t("saveFirst")}</p>}
      {release.actions.map((action) => (
        <Action
          key={action}
          id={`${release.id} ${action}`}
          label={t(`action.${action}`)}
          intro={t(`intro.${action}`)}
          fields={[{ name: "note", label: t("noteLabel"), kind: "long", max: 1000, isOptional: action === "submit" || action === "publish" }]}
          isDisabled={isChanged}
          isHeld={action === "publish" || action === "withdraw"}
          schema={releaseActionRequestSchema}
          reply={reply}
          call={({ note }) => ({ path: `${path}/actions`, body: { action, version: release.version, note: note || null } })}
          onDone={(next) => onDone(next, t(`done.${action}`))}
          onOutdated={onOutdated}
          explain={({ code }) => (code === "VALIDATION_FAILED" && (action === "submit" || action === "publish") ? t("incomplete") : undefined)}
        />
      ))}
    </>
  );
}

export type SourceForm = { name: string; url: string; checkedOn: string };
export const sourceFormOf = (source: Release["source"]): SourceForm => source ?? { name: "", url: "", checkedOn: "" };
export const sourceOf = ({ name, url, checkedOn }: SourceForm) => (name || url || checkedOn ? { name: name.trim(), url: url.trim(), checkedOn } : null);

export function SourceFields({ value, onChange }: { value: SourceForm; onChange: (value: SourceForm) => void }) {
  const t = useTranslations("releases");
  return (
    <div className={commerce.fields}>
      <TextField name="source.name" label={t("sourceName")} maxLength={200} value={value.name} onChange={(name) => onChange({ ...value, name })} />
      <TextField name="source.url" type="url" label={t("sourceUrl")} maxLength={500} value={value.url} onChange={(url) => onChange({ ...value, url })} />
      <TextField name="source.checkedOn" type="date" label={t("checkedOn")} help={t("checkedOnHelp")} value={value.checkedOn} onChange={(checkedOn) => onChange({ ...value, checkedOn })} />
    </div>
  );
}
