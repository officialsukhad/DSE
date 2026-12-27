"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { studentTaskSchema, type StudentTask, type WorkVersion } from "../../contracts/marking";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Said, Section, StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { AttachedFiles } from "./attached-files";
import { isSameWork, taskPath, type KeptDraft, type Paragraph } from "./draft-keeper";
import exam from "./exam.module.css";
import question from "./question.module.css";
import { cleanWords } from "./words";
import { compareWriting, textOf } from "./writing";
import { WritingCount } from "./writing-count";

type WorkVersionsProps = { task: StudentTask; kept: KeptDraft; onChanged: (task: StudentTask) => void };

/** What was handed in, newest first, with the student's own check and two versions beside each other. */
export function WorkVersions({ task, kept, onChanged }: WorkVersionsProps) {
  const t = useTranslations("work");
  const { versions } = task;
  const newest = versions[0]!;
  const isDraftNew = !isSameWork(kept, { paragraphs: newest.paragraphs, fileIds: newest.files.map(({ id }) => id) });
  return (
    <>
      <Section title={t("versions")}>
        <ol className={commerce.list}>
          {versions.map((version, index) => (
            <li key={version.number}>
              <Version task={task} version={version} isOpen={index === 0} onChanged={onChanged} />
            </li>
          ))}
        </ol>
      </Section>
      {(versions.length > 1 || isDraftNew) && (
        <Section title={t("compare")}>
          <Compare versions={versions} draft={isDraftNew ? kept.paragraphs : null} />
        </Section>
      )}
    </>
  );
}

type VersionProps = { task: StudentTask; version: WorkVersion; isOpen: boolean; onChanged: (task: StudentTask) => void };

function Version({ task, version, isOpen, onChanged }: VersionProps) {
  const t = useTranslations("work");
  const locale = useLocale();
  const { number, submittedAt, isLate, paragraphs, files } = version;
  const text = textOf(paragraphs);
  return (
    <details className={commerce.fold} open={isOpen}>
      <summary>
        {t("version", { number })}, {shownMoment(locale, submittedAt)}
      </summary>
      <div className={commerce.stack}>
        {isLate && (
          <p>
            <StateBadge look="wait">{t("wasLate")}</StateBadge>
          </p>
        )}
        <p className={question.words}>{text || t("nothing")}</p>
        {text && <WritingCount text={text} />}
        <AttachedFiles ids={files.map(({ id }) => id)} />
        {task.markedBy === "self" && <SelfCheck task={task} version={version} onChanged={onChanged} />}
      </div>
    </details>
  );
}

/** The student looks at each point and gives the marks. Nothing here is judged by the site. */
function SelfCheck({ task: { id, criteria }, version: { number, selfCheck }, onChanged }: Omit<VersionProps, "isOpen">) {
  const t = useTranslations("work");
  const all = useTranslations();
  const locale = useLocale();
  const { values, change, reset } = useFormDraft(`self-check ${id} ${number}`, {
    marks: Object.fromEntries(selfCheck?.marks.map(({ criterionId, marks }) => [criterionId, marks]) ?? []) as Record<string, number>,
    note: selfCheck?.note ?? "",
  });
  const [said, setSaid] = useState("");
  const { send, isPending, failure, waitSeconds } = useRequest();
  const isComplete = selfCheck !== null && criteria.every((criterion) => selfCheck.marks.some(({ criterionId }) => criterionId === criterion.id));
  const save = async () => {
    setSaid("");
    const result = await send({
      method: "PUT",
      path: withQuery(`${taskPath(id)}/versions/${number}/self-check`, { locale }),
      body: { marks: Object.entries(values.marks).map(([criterionId, marks]) => ({ criterionId, marks })), note: cleanWords(values.note) || null },
      reply: studentTaskSchema,
    });
    if (!result?.ok) return;
    onChanged(result.data);
    reset();
    setSaid(t("checkSaved"));
  };
  return (
    <section aria-label={`${t("check")}, ${t("version", { number })}`} className={commerce.box}>
      <h3>{t("check")}</h3>
      <p className={commerce.note}>{t("checkHelp")}</p>
      {isComplete && (
        <p>
          <strong>
            {t("checkTotal", {
              marks: selfCheck.marks.reduce((sum, { marks }) => sum + marks, 0),
              outOf: criteria.reduce((sum, { maximum }) => sum + maximum, 0),
            })}
          </strong>
        </p>
      )}
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form
        onSubmit={(event) => {
          event.preventDefault();
          if (!isPending) void save();
        }}
      >
        <div className={commerce.fields}>
          {criteria.map(({ id: criterionId, name, maximum }) => (
            <Select
              key={criterionId}
              label={name}
              placeholder={all("myTests.choose")}
              options={Array.from({ length: maximum * 2 + 1 }, (_, index) => ({ id: String(index / 2), label: all("study.marks", { marks: index / 2, outOf: maximum }) }))}
              value={values.marks[criterionId] === undefined ? null : String(values.marks[criterionId])}
              onChange={(key) => key !== null && change({ marks: { ...values.marks, [criterionId]: Number(key) } })}
            />
          ))}
        </div>
        <TextField label={t("checkNote")} optional={all("form.optional")} rows={3} maxLength={2000} value={values.note} onChange={(note) => change({ note })} />
        <div>
          <Button type="submit" variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("saveCheck")}
          </Button>
        </div>
      </Form>
      <Said>{said}</Said>
    </section>
  );
}

const draftKey = "draft";
type Comparable = { number: number; paragraphs: readonly Paragraph[] };

/** Two versions beside each other. A paragraph that changed says so in words. */
export function Compare({ versions, draft }: { versions: readonly Comparable[]; draft: readonly Paragraph[] | null }) {
  const t = useTranslations("work");
  const all = useTranslations();
  const choices = [
    ...(draft ? [{ id: draftKey, label: t("draftNow"), paragraphs: draft }] : []),
    ...versions.map(({ number, paragraphs }) => ({ id: String(number), label: t("version", { number }), paragraphs })),
  ];
  const [chosen, setChosen] = useState<{ before: string | null; after: string | null }>({ before: null, after: null });
  const after = choices.find(({ id }) => id === chosen.after) ?? choices[0];
  const before = choices.find(({ id }) => id === chosen.before) ?? choices[1];
  if (!before || !after) return null;
  const rows = compareWriting(before.paragraphs, after.paragraphs);
  const isAllSame = rows.every(({ change }) => change === "same");
  return (
    <>
      <div className={commerce.fields}>
        <Select label={t("left")} placeholder={all("myTests.choose")} options={choices} value={before.id} onChange={(key) => setChosen({ before: String(key), after: after.id })} />
        <Select label={t("right")} placeholder={all("myTests.choose")} options={choices} value={after.id} onChange={(key) => setChosen({ before: before.id, after: String(key) })} />
      </div>
      {isAllSame && <p role="status">{t("textSame")}</p>}
      <ol className={commerce.list}>
        {rows.map(({ id, before: left, after: right, change }) => (
          <li key={id} className={commerce.stack}>
            <div>
              <StateBadge look={change === "same" ? undefined : change === "added" ? "good" : "wait"}>{t(`change.${change}`)}</StateBadge>
            </div>
            <div className={exam.two}>
              {([[before.label, left], [after.label, right]] as const).map(([label, text], side) => (
                <div key={side} className={question.answer}>
                  <strong>{label}</strong>
                  <p className={question.words}>{text ?? t("notThere")}</p>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
