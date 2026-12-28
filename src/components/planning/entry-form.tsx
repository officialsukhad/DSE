"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { createEntryRequestSchema, entryKinds, planEntriesResponseSchema, planEntrySchema, type PlanEntry } from "../../contracts/planner";
import type { Locale } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { callApi } from "../identity/api-client";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { cleanWords } from "../learning/words";
import { useDraft } from "../publishing/use-draft";
import { addDays, shortDay } from "./days";
import { useSubjects } from "./use-subjects";

export type OpenForm = { entry: PlanEntry | null; day: string };
const none = "none";
const span = 41;

/** The newest version of an entry, wherever it was moved to: around its day first, then the days to come. Null when it is not found. */
async function findEntry(locale: Locale, id: string, day: string, today: string): Promise<PlanEntry | null> {
  for (const from of [addDays(day, -21), today, addDays(today, span + 1), addDays(today, 2 * (span + 1))]) {
    const result = await callApi({ method: "GET", path: withQuery("/study-plan/entries", { locale, from, to: addDays(from, span) }), reply: planEntriesResponseSchema });
    if (!result.ok) return null;
    const found = result.data.entries.find((entry) => entry.id === id);
    if (found) return found;
  }
  return null;
}

type EntryFormProps = { open: OpenForm; today: string; onSaved: () => void; onClose: () => void };

/** Adds or changes one entry. Whatever goes wrong, the typed words stay. */
export function EntryForm({ open, today, onSaved, onClose }: EntryFormProps) {
  const t = useTranslations("planner");
  const all = useTranslations();
  const locale = useLocale();
  const subjects = useSubjects();
  const [entry, setEntry] = useState(open.entry);
  const [isGone, setIsGone] = useState(false);
  const [newId] = useState(() => crypto.randomUUID() as string);
  const work = useDraft(`plan entry ${entry?.id ?? "new"}`, entry?.version ?? 0, {
    id: newId,
    kind: entry?.kind ?? ("study" as PlanEntry["kind"]),
    title: entry?.title ?? "",
    subject: entry?.subject ?? none,
    day: entry?.day ?? open.day,
    startsAt: entry?.startsAt ?? "",
    minutes: String(entry?.minutes ?? 30),
  });
  const { form, change } = work;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const isNew = entry === null || isGone;

  const save = async () => {
    const content = {
      kind: form.kind,
      title: cleanWords(form.title),
      subject: form.subject === none ? null : form.subject,
      day: form.day,
      startsAt: form.startsAt || null,
      minutes: /^\d+$/.test(form.minutes.trim()) ? Number(form.minutes) : null,
    };
    const create = { id: form.id, ...content, link: isGone && entry ? entry.link : { kind: "none" } };
    const checked = createEntryRequestSchema.safeParse(create);
    const wrong = checked.success ? {} : fieldErrorWording(all, fieldErrorsOf(checked.error, create));
    // The minutes are a number, and not a number of letters.
    if (wrong.minutes && content.minutes !== null) wrong.minutes = all("form.outOfRange", { min: 5, max: 480 });
    setErrors(wrong);
    if (!checked.success) return;
    const result = await request.send(
      isNew
        ? { method: "POST", path: "/study-plan/entries", body: create, reply: planEntrySchema, isKeyed: true }
        : { method: "PUT", path: `/study-plan/entries/${encodeURIComponent(entry.id)}`, body: { version: entry.version, ...content, isDone: entry.isDone }, reply: planEntrySchema },
    );
    if (!result) return;
    if (result.ok) {
      work.drop();
      return onSaved();
    }
    const { failure } = result;
    if (failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(all, failure.fields));
    if (isNew) return;
    if (failure.code === "NOT_FOUND") return setIsGone(true);
    if (failure.code !== "CONFLICT") return;
    const newest = await findEntry(locale, entry.id, entry.day, today);
    if (newest) setEntry(newest);
  };
  return (
    <section aria-label={t(entry ? "editTitle" : "addTitle")}>
      <KeptForm
        work={work}
        request={{ ...request, isGone, save: async () => save() }}
        errors={errors}
        label={t(entry ? "save" : "addSave")}
        onSave={() => void save()}
        onClose={onClose}
        other={entry && <p>{[entry.title, shortDay(locale, entry.day), entry.startsAt, t("minutes", { count: entry.minutes })].filter(Boolean).join(" · ")}</p>}
      >
        <TextField autoFocus name="title" maxLength={200} label={t("field.title")} value={form.title} onChange={(title) => change({ title })} />
        <div className={commerce.fields}>
          <TextField name="day" type="date" label={t("field.day")} value={form.day} onChange={(day) => change({ day })} />
          <TextField name="startsAt" type="time" label={t("field.startsAt")} optional={all("form.optional")} value={form.startsAt} onChange={(startsAt) => change({ startsAt })} />
          <TextField name="minutes" inputMode="numeric" label={t("field.minutes")} value={form.minutes} onChange={(minutes) => change({ minutes })} />
          <Select name="kind" label={t("field.kind")} placeholder={t("choose")} options={entryKinds.map((id) => ({ id, label: t(`kinds.${id}`) }))} value={form.kind} onChange={(kind) => change({ kind: kind as PlanEntry["kind"] })} />
          <Select name="subject" label={t("field.subject")} placeholder={t("choose")} options={[{ id: none, label: t("noSubject") }, ...subjects.every(form.subject === none ? [] : [form.subject])]} value={form.subject} onChange={(subject) => change({ subject: String(subject) })} />
        </div>
      </KeptForm>
    </section>
  );
}
