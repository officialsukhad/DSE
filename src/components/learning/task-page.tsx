"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { markedBy } from "../../contracts/assessment";
import { lateRules, managedTaskSchema, taskKinds, type ManagedTask } from "../../contracts/marking";
import { destinationPath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import { useOwn } from "../account/use-own";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { DraftForm } from "../publishing/draft-form";
import { BothField, choicesOf } from "../publishing/fields";
import { shownIn } from "../publishing/form-values";
import { moved, OrderedList } from "../publishing/ordered-list";
import styles from "../publishing/publishing.module.css";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { useDraft } from "../publishing/use-draft";
import { AddFiles } from "./attached-files";
import { BothBlocksField } from "./blocks-field";
import { ItemActions, ItemState, useLearningOptions } from "./course-items";
import { checkTask, missingInTask, newCriterion, refusedTask, taskFieldName, taskFormOf, type CriterionForm, type TaskForm } from "./task-form";
import { TaskPreview } from "./task-view";

const managedTaskPath = (id: string): `/${string}` => `/managed-tasks/${encodeURIComponent(id)}`;
const mostCriteria = 12;

/** P15d. One assignment or essay of a course, with its marking scheme. */
export function TaskPage({ taskId }: { taskId: string }) {
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <TaskLoader key={taskId} taskId={taskId} />
    </NeedsPermission>
  );
}

function TaskLoader({ taskId }: { taskId: string }) {
  const t = useTranslations("tasks");
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn(managedTaskPath(taskId), managedTaskSchema);
  return (
    <StaffFrame
      title={data ? shownIn(locale, data.title) : t("title")}
      intro={data && <ItemState item={data} />}
      backHref={destinationPath(locale, "tutor", "assignments")}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && <TaskEditor task={data} onChanged={set} reload={() => void reload()} />}
    </StaffFrame>
  );
}

type EditorProps = { task: ManagedTask; onChanged: (task: ManagedTask) => void; reload: () => void };

function TaskEditor({ task, onChanged, reload }: EditorProps) {
  const t = useTranslations();
  const { id, version, content, archived } = task;
  const savedForm = useMemo(() => taskFormOf(content), [content]);
  const work = useDraft<TaskForm>(`task ${id}`, version, savedForm);
  const checked = checkTask(work.form, t);
  const missing = missingInTask(content);
  return (
    <>
      {archived ? (
        <p>{t("publishing.cannotEdit")}</p>
      ) : (
        <DraftForm
          work={work}
          request={(next) => ({ method: "PUT", path: managedTaskPath(id), body: { version, content: next } })}
          reply={managedTaskSchema}
          check={(form) => checkTask(form, t)}
          refused={(fields) => refusedTask(fields, t)}
          onSaved={onChanged}
          onOutdated={reload}
        >
          <TaskFields id={id} form={work.form} change={work.change} />
        </DraftForm>
      )}
      <section className={styles.section}>
        <h2>{t("bank.previewTitle")}</h2>
        {"content" in checked ? (
          <div className={styles.preview}>
            <TaskPreview content={checked.content} />
          </div>
        ) : (
          <p className={styles.note}>{t("bank.previewLater")}</p>
        )}
      </section>
      <ItemActions
        item={task}
        path={`${managedTaskPath(id)}/actions`}
        reply={managedTaskSchema}
        isUnsaved={work.isChanged}
        intro={t("tasks.finishIntro")}
        missing={missing.length > 0 ? t("bank.missing", { fields: missing.map((name) => taskFieldName(t, name)).join("; ") }) : null}
        onChanged={onChanged}
        onOutdated={reload}
      />
    </>
  );
}

type FieldsProps = { id: string; form: TaskForm; change: (part: Partial<TaskForm>) => void };

function TaskFields({ id, form, change }: FieldsProps) {
  const t = useTranslations();
  const options = useLearningOptions();
  const canBeMarkedByStaff = options?.staffHelp ?? false;
  const canAddPictures = options?.canUploadFiles ?? false;
  const { languages } = form;
  const shared = { languages, canAddPictures, uploadId: `task ${id}` };
  const upload = (field: string) => ({ ...shared, uploadId: `task ${id} ${field}` });
  const number = (name: "from" | "to" | "minutes" | "dueAfterDays", field: string, help?: string) => (
    <TextField
      name={field}
      label={t(`tasks.field.${name}`)}
      optional={t("form.optional")}
      {...(help && { help })}
      inputMode="numeric"
      autoComplete="off"
      value={form[name]}
      onChange={(text) => change({ [name]: text })}
    />
  );
  return (
    <>
      <BothField name="title" label={t("tasks.field.title")} value={form.title} onChange={(title) => change({ title })} />
      <div className={styles.pair}>
        <Select
          name="kind"
          label={t("tasks.kind")}
          help={t("tasks.kindHelp")}
          placeholder={t("publishing.choose")}
          options={choicesOf(taskKinds, (key) => t(`tasks.kinds.${key}`))}
          value={form.kind}
          onChange={(key) => change({ kind: key as TaskForm["kind"] })}
        />
        <CheckboxGroup
          name="languages"
          label={t("bank.field.languages")}
          help={t("bank.languagesHelp")}
          options={choicesOf(["en", "zh-HK"] as const, (key) => t(`publishing.language.${key}`))}
          value={languages}
          onChange={(keys) => change({ languages: (["en", "zh-HK"] as Locale[]).filter((key) => keys.includes(key)) })}
        />
      </div>
      <BothBlocksField {...upload("prompt")} name="prompt" label={t("tasks.field.prompt")} help={t("tasks.promptHelp")} rows={5} value={form.prompt} onChange={(prompt) => change({ prompt })} />
      <section aria-label={t("tasks.field.fileIds")} className={styles.section}>
        <h2>{t("tasks.field.fileIds")}</h2>
        <AddFiles uploadId={`task files ${id}`} purpose="taskFile" label={t("tasks.field.fileIds")} ids={form.fileIds} onChange={(fileIds) => change({ fileIds })} />
      </section>
      <div className={styles.pair}>
        {number("from", "length.from", t("tasks.lengthHelp"))}
        {number("to", "length.to")}
        {number("minutes", "minutes", t("tasks.minutesHelp"))}
        {number("dueAfterDays", "dueAfterDays", t("tasks.dueHelp"))}
        <Select
          name="late"
          label={t("tasks.field.late")}
          placeholder={t("publishing.choose")}
          options={choicesOf(lateRules, (key) => t(`tasks.late.${key}`))}
          value={form.late}
          onChange={(key) => change({ late: key as TaskForm["late"] })}
        />
        {/* While nobody on the staff marks, there is nothing to choose. */}
        {(canBeMarkedByStaff || form.markedBy === "staff") && (
          <Select
            name="markedBy"
            label={t("tasks.field.markedBy")}
            placeholder={t("publishing.choose")}
            options={choicesOf(
              markedBy.filter((key) => key === "self" || canBeMarkedByStaff),
              (key) => t(`tests.markedBy.${key}`),
            )}
            value={form.markedBy}
            onChange={(key) => change({ markedBy: key as TaskForm["markedBy"] })}
          />
        )}
      </div>
      <Checkbox name="canAttach" label={t("bank.canAttach")} isSelected={form.canAttach} onChange={(canAttach) => change({ canAttach })} />
      <Criteria {...shared} criteria={form.criteria} onChange={(criteria) => change({ criteria })} />
      <BothBlocksField {...upload("guide")} name="guide" label={t("tasks.field.guide")} help={t("tasks.guideHelp")} rows={5} value={form.guide} onChange={(guide) => change({ guide })} />
      <BothBlocksField
        {...upload("exampleAnswer")}
        name="exampleAnswer"
        label={t("tasks.field.exampleAnswer")}
        help={t("tasks.exampleHelp")}
        isOptional
        rows={5}
        value={form.exampleAnswer}
        onChange={(exampleAnswer) => change({ exampleAnswer })}
      />
      {!canBeMarkedByStaff && <p className={styles.note}>{t("tasks.selfMarked")}</p>}
    </>
  );
}

type CriteriaProps = {
  criteria: readonly CriterionForm[];
  onChange: (criteria: CriterionForm[]) => void;
  languages: readonly Locale[];
  canAddPictures: boolean;
  uploadId: string;
};

/** The points that the work is looked at for. Students see them before they write. */
function Criteria({ criteria, onChange, uploadId, ...shared }: CriteriaProps) {
  const t = useTranslations();
  const put = (id: string, part: Partial<CriterionForm>) => onChange(criteria.map((other) => (other.id === id ? { ...other, ...part } : other)));
  return (
    <section aria-label={t("tasks.field.criteria")} className={styles.section}>
      <h2>{t("tasks.field.criteria")}</h2>
      <p className={styles.note}>{t("tasks.criteriaHelp")}</p>
      {criteria.length === 0 && <p>{t("tasks.noCriteria")}</p>}
      <OrderedList
        label={t("tasks.field.criteria")}
        items={criteria.map((criterion, index) => {
          const place = `criteria.${index}`;
          const name = t("tasks.criterion", { number: index + 1 });
          return {
            key: criterion.id,
            name,
            content: (
              <div role="group" aria-label={name} className={styles.stack}>
                <strong>{name}</strong>
                <BothField name={`${place}.name`} label={t("tasks.field.name")} value={criterion.name} onChange={(value) => put(criterion.id, { name: value })} />
                <TextField
                  name={`${place}.maximum`}
                  label={t("tasks.field.maximum")}
                  inputMode="numeric"
                  autoComplete="off"
                  value={criterion.maximum}
                  onChange={(maximum) => put(criterion.id, { maximum })}
                />
                <BothBlocksField
                  {...shared}
                  uploadId={`${uploadId} ${criterion.id}`}
                  name={`${place}.description`}
                  label={t("tasks.field.description")}
                  isOptional
                  value={criterion.description}
                  onChange={(description) => put(criterion.id, { description })}
                />
              </div>
            ),
          };
        })}
        onMove={(from, to) => onChange(moved(criteria, from, to))}
        onRemove={(index) => onChange(criteria.filter((_, place) => place !== index))}
      />
      {criteria.length < mostCriteria && (
        <div>
          <Button id="criteria" variant="outline" onPress={() => onChange([...criteria, newCriterion()])}>
            {t("tasks.addCriterion")}
          </Button>
        </div>
      )}
    </section>
  );
}
