"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { examReleaseSchema, saveExamReleaseRequestSchema, type ExamRelease } from "../../contracts/planner";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { cleanWords } from "../learning/words";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { focusField } from "../publishing/problem-list";
import { NeedsPermission } from "../publishing/staff-frame";
import { useDraft } from "../publishing/use-draft";
import { fullDay } from "./days";
import { OfficialSource } from "./official-source";
import type { ReferenceWorkspace } from "./reference-data-page";
import { ReleaseActions, ReleaseState, SourceFields, sourceFormOf, sourceOf } from "./release-parts";
import { useSubjects } from "./use-subjects";

const none = "none";
const mostDates = 200;

export function ExamReleasePage({ releaseId, workspace }: { releaseId: string; workspace: ReferenceWorkspace }) {
  return (
    <NeedsPermission anyOf={["referenceData.edit", "referenceData.publish"]}>
      <Editor releaseId={releaseId} workspace={workspace} />
    </NeedsPermission>
  );
}

const formOf = ({ source, items }: ExamRelease) => ({
  source: sourceFormOf(source),
  items: items.map(({ id, subject, title, day, startsAt }) => ({ id, subject: subject ?? none, en: title.en, zh: title["zh-HK"], day, startsAt: startsAt ?? "" })),
});

function Editor({ releaseId, workspace }: { releaseId: string; workspace: ReferenceWorkspace }) {
  const t = useTranslations("releases");
  const locale = useLocale();
  const path: `/${string}` = `/managed-exam-dates/${encodeURIComponent(releaseId)}`;
  const { data: release, failure, reload, set } = useOwn(path, examReleaseSchema);
  const [said, setSaid] = useState("");
  const [isChanged, setIsChanged] = useState(false);
  return (
    <PageFrame
      title={release ? t("examDatesOf", { year: String(release.year), number: release.number }) : t("examDates")}
      back={{ href: destinationPath(locale, workspace, "referenceData"), label: t("title") }}
      isLoading={!release && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {release && (
        <>
          <ReleaseState release={release} />
          <Said>{said}</Said>
          {release.canEdit ? (
            <Form
              release={release}
              path={path}
              onChange={setIsChanged}
              onSaved={(next) => {
                set(next);
                setSaid(t("saved"));
              }}
              onOutdated={() => void reload()}
            />
          ) : (
            <Shown release={release} />
          )}
          <Section title={t("next")}>
            <ReleaseActions
              release={release}
              path={path}
              reply={examReleaseSchema}
              isChanged={release.canEdit && isChanged}
              onOutdated={() => void reload()}
              onDone={(next, words) => {
                set(next);
                setSaid(words);
              }}
            />
          </Section>
        </>
      )}
    </PageFrame>
  );
}

/** What the second person compares with the official site, one line at a time. */
function Shown({ release }: { release: ExamRelease }) {
  const t = useTranslations("releases");
  const locale = useLocale();
  const { nameOf } = useSubjects();
  return (
    <Section title={t("dates")}>
      {release.source ? <OfficialSource source={release.source} /> : <p>{t("noSource")}</p>}
      {release.items.length === 0 ? (
        <p>{t("noDates")}</p>
      ) : (
        <ul className={commerce.list}>
          {release.items.map(({ id, subject, title, day, startsAt }) => (
            <li key={id} className={commerce.item}>
              <strong lang="en">{title.en || "–"}</strong>
              <strong lang="zh-HK">{title["zh-HK"] || "–"}</strong>
              <p>
                {fullDay(locale, day)}
                {startsAt && `, ${startsAt}`}
              </p>
              <p className={commerce.note}>{subject ? nameOf(subject) : t("allSubjects")}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

type FormProps = { release: ExamRelease; path: `/${string}`; onChange: (isChanged: boolean) => void; onSaved: (release: ExamRelease) => void; onOutdated: () => void };

function Form({ release, path, onChange, onSaved, onOutdated }: FormProps) {
  const t = useTranslations("releases");
  const all = useTranslations();
  const subjects = useSubjects();
  const work = useDraft(`exam release ${release.id}`, release.version, formOf(release));
  const { form, isChanged } = work;
  const [wasChanged, setWasChanged] = useState(false);
  if (wasChanged !== isChanged) {
    setWasChanged(isChanged);
    onChange(isChanged);
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const edit = (index: number, part: Partial<(typeof form.items)[number]>) => work.change({ items: form.items.map((item, at) => (at === index ? { ...item, ...part } : item)) });
  const save = async () => {
    const body = {
      version: release.version,
      source: sourceOf(form.source),
      items: form.items.map(({ id, subject, en, zh, day, startsAt }) => ({ id, subject: subject === none ? null : subject, title: { en: cleanWords(en), "zh-HK": cleanWords(zh) }, day, startsAt: startsAt || null })),
    };
    const checked = saveExamReleaseRequestSchema.safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    setErrors(wrong);
    if (!checked.success) return focusField(Object.keys(wrong)[0]!);
    const result = await request.send({ method: "PUT", path, body, reply: examReleaseSchema });
    if (!result) return;
    if (result.ok) {
      work.saved(form, result.data.version);
      return onSaved(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    if (result.failure.code === "CONFLICT") onOutdated();
  };
  return (
    <KeptForm
      work={work}
      request={{ ...request, isGone: false, save: async () => save() }}
      errors={errors}
      label={t("save")}
      onSave={() => void save()}
      other={<p>{t("theirs", { count: release.items.length, source: release.source?.name ?? "–" })}</p>}
    >
      <Section title={t("source")}>
        <p className={commerce.note}>{t("sourceHelp")}</p>
        <SourceFields value={form.source} onChange={(source) => work.change({ source })} />
      </Section>
      <Section title={t("dates")}>
        <ol className={commerce.list}>
          {form.items.map((item, index) => (
            <li key={item.id} className={commerce.item}>
              <div role="group" aria-label={t("dateNumber", { number: index + 1 })} className={commerce.fields}>
                <TextField name={`items.${index}.title.en`} label={t("titleEn")} lang="en" maxLength={200} value={item.en} onChange={(en) => edit(index, { en })} />
                <TextField name={`items.${index}.title.zh-HK`} label={t("titleZh")} lang="zh-HK" maxLength={200} value={item.zh} onChange={(zh) => edit(index, { zh })} />
                <Select name={`items.${index}.subject`} label={t("subject")} placeholder={t("subject")} options={[{ id: none, label: t("allSubjects") }, ...subjects.every(item.subject === none ? [] : [item.subject])]} value={item.subject} onChange={(subject) => edit(index, { subject: String(subject) })} />
                <TextField name={`items.${index}.day`} type="date" label={t("day")} value={item.day} onChange={(day) => edit(index, { day })} />
                <TextField name={`items.${index}.startsAt`} type="time" label={t("startsAt")} optional={all("form.optional")} value={item.startsAt} onChange={(startsAt) => edit(index, { startsAt })} />
              </div>
              <div>
                <Button aria-label={t("removeDate", { number: index + 1 })} onPress={() => work.change({ items: form.items.filter((_, at) => at !== index) })}>
                  {t("remove")}
                </Button>
              </div>
            </li>
          ))}
        </ol>
        {form.items.length < mostDates && (
          <div>
            <Button variant="outline" onPress={() => work.change({ items: [...form.items, { id: crypto.randomUUID(), subject: none, en: "", zh: "", day: "", startsAt: "" }] })}>
              {t("addDate")}
            </Button>
          </div>
        )}
      </Section>
    </KeptForm>
  );
}
