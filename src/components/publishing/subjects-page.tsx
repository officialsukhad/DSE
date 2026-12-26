"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import {
  managedSubjectSchema,
  managedSubjectsResponseSchema,
  saveSubjectRequestSchema,
  type ManagedSubject,
} from "../../contracts/publishing";
import { Editor } from "../account/editor";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { shownList } from "../catalogue/format";
import { Checkbox } from "../controls/checkbox";
import { TextField } from "../controls/text-field";
import { subjectDraft } from "../identity/drafts";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { BothField } from "./fields";
import { shownIn } from "./form-values";
import styles from "./publishing.module.css";
import { NeedsPermission, StaffFrame } from "./staff-frame";

/** P29a. The subjects that courses belong to. */
export function SubjectsPage() {
  return (
    <NeedsPermission anyOf={["category.manage"]}>
      <Subjects />
    </NeedsPermission>
  );
}

function Subjects() {
  const t = useTranslations("subjects");
  const locale = useLocale();
  const { data, failure, reload } = useOwn("/admin/subjects", managedSubjectsResponseSchema);
  return (
    <StaffFrame
      title={t("title")}
      intro={t("intro")}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data?.items.map((subject) => {
        const name = shownIn(locale, subject.name);
        return (
          <Editor
            key={subject.key}
            id={`subject-${subject.key}`}
            title={name}
            editLabel={t("edit", { name })}
            onOpen={() =>
              subjectDraft.set({
                name: subject.name,
                levels: subject.resultLevels.join("\n"),
                levelsReviewed: subject.levelsReviewed,
                hidden: subject.hidden,
              })
            }
            onClosed={reload}
            view={
              <>
                <p>
                  {subject.name.en} · <span lang="zh-HK">{subject.name["zh-HK"]}</span>
                </p>
                <p className={styles.note}>
                  {t(subject.levelsReviewed ? "levelsShown" : "levelsNotShown")}: {shownList(locale, subject.resultLevels)}
                </p>
                {subject.hidden && <p className={styles.state}>{t("isHidden")}</p>}
              </>
            }
          >
            {(close) => <SubjectForm subject={subject} onDone={close} />}
          </Editor>
        );
      })}
    </StaffFrame>
  );
}

function SubjectForm({ subject, onDone }: { subject: ManagedSubject; onDone: (message: string) => void }) {
  const t = useTranslations();
  const draft = useStore(subjectDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const change = (part: Partial<typeof draft>) => subjectDraft.set({ ...subjectDraft.get(), ...part });

  const save = async () => {
    const levels = draft.levels.split("\n").map((level) => level.trim()).filter(Boolean);
    const { name, levelsReviewed, hidden } = draft;
    const { version, order } = subject;
    const parsed = saveSubjectRequestSchema.safeParse({ version, order, name, levelsReviewed, hidden, resultLevels: levels });
    if (!parsed.success) {
      const wrong: Record<string, string> = {};
      for (const { path } of parsed.error.issues) {
        if (path[0] === "resultLevels") wrong.levels = t(levels.length === 0 ? "form.required" : "subjects.levelsWrong");
        else {
          const isEmpty = !name[path[1] as "en"]?.trim();
          wrong[path.join(".")] = isEmpty ? t("form.required") : t("form.tooLong", { max: 100 });
        }
      }
      return setErrors(wrong);
    }
    setErrors({});
    const result = await request.send({
      method: "PUT",
      path: `/admin/subjects/${encodeURIComponent(subject.key)}`,
      body: parsed.data,
      reply: managedSubjectSchema,
    });
    if (result?.ok) onDone(t("subjects.saved"));
    // Closing reads the list again, so the next try starts from what is true now.
    else if (result?.failure.code === "CONFLICT") onDone(t("subjects.changedMeanwhile"));
  };
  return (
    <SaveForm request={request} errors={errors} onSave={() => void save()}>
      <BothField name="name" label={t("subjects.name")} value={draft.name} onChange={(name) => change({ name })} />
      <TextField
        name="levels"
        rows={8}
        label={t("subjects.levels")}
        help={t("subjects.levelsHelp")}
        value={draft.levels}
        onChange={(levels) => change({ levels })}
      />
      <Checkbox
        name="levelsReviewed"
        label={t("subjects.reviewed")}
        help={t("subjects.reviewedHelp")}
        isSelected={draft.levelsReviewed}
        onChange={(levelsReviewed) => change({ levelsReviewed })}
      />
      <Checkbox
        name="hidden"
        label={t("subjects.hidden")}
        help={t("subjects.hiddenHelp")}
        isSelected={draft.hidden}
        onChange={(hidden) => change({ hidden })}
      />
    </SaveForm>
  );
}
