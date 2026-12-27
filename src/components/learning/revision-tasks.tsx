"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { revisionTaskSchema, revisionTasksResponseSchema, type RevisionTask } from "../../contracts/assessment";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { Confirm, ListOfPages, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { useDraft } from "../publishing/use-draft";
import { findNewest, KeptForm, useKeptSave } from "./kept-form";
import { momentOf } from "./time";
import { useChanges } from "./use-notes";
import { cleanWords } from "./words";

const lists = { paths: ["/revision-tasks"] as const, reply: revisionTasksResponseSchema };
type Changes = ReturnType<typeof useChanges<RevisionTask>>;

/** The student's own list of what to revise, with days. */
export function RevisionTasks({ changes }: { changes: Changes }) {
  const t = useTranslations("revision");
  const pages = useOwnPages("/revision-tasks", revisionTasksResponseSchema);
  const [isWriting, setIsWriting] = useState(false);
  const items = changes.in(pages.items).sort((a, b) => Number(a.isDone) - Number(b.isDone) || (a.dueOn ?? "9").localeCompare(b.dueOn ?? "9"));
  return (
    <Section title={t("title")}>
      <ListOfPages pages={{ ...pages, items }} label={t("title")} empty={<p>{t("none")}</p>}>
        {(task) => <TaskLine key={task.id} task={task} changes={changes} />}
      </ListOfPages>
      {isWriting ? (
        <RevisionForm item="revision new" task={null} start={{ title: "", about: { kind: "none" } }} onSaved={changes.put} onClose={() => setIsWriting(false)} />
      ) : (
        <div>
          <Button variant="outline" onPress={() => setIsWriting(true)}>
            {t("add")}
          </Button>
        </div>
      )}
    </Section>
  );
}

function TaskLine({ task, changes }: { task: RevisionTask; changes: Changes }) {
  const t = useTranslations("revision");
  const locale = useLocale();
  const { id, version, title, dueOn, isDone, about } = task;
  const [isEditing, setIsEditing] = useState(false);
  const [note, setNote] = useState("");
  const { send, isPending, failure, setFailure, waitSeconds } = useRequest();
  const path: `/${string}` = `/revision-tasks/${encodeURIComponent(id)}`;
  const finish = async () => {
    setNote("");
    const result = await send({ method: "PUT", path, body: { version, title, dueOn, isDone: !isDone }, reply: revisionTaskSchema });
    if (!result) return;
    if (result.ok) return changes.put(result.data);
    const newest = result.failure.code === "CONFLICT" ? await findNewest(lists, id) : result.failure.code === "NOT_FOUND" ? "gone" : null;
    if (newest === "gone") return changes.remove(id);
    if (!newest) return;
    setFailure(null);
    changes.put(newest);
    setNote(t("changedElsewhere"));
  };
  const remove = async () => {
    const result = await send({ method: "DELETE", path });
    if (result?.ok) changes.remove(id);
  };
  if (isEditing) {
    return (
      <li>
        <RevisionForm item={`revision ${id}`} task={task} start={task} onSaved={changes.put} onClose={() => setIsEditing(false)} />
      </li>
    );
  }
  return (
    <li className={commerce.item}>
      <strong className={commerce.name}>{title}</strong>
      <p className={commerce.note}>{[isDone && t("done"), dueOn && t("on", { date: shownDay(locale, momentOf(dueOn)) })].filter(Boolean).join(" · ") || t("noDay")}</p>
      {about.kind === "attempt" && <Link href={linkedPagePath(locale, "examResults", { attemptId: about.attemptId })}>{t("openResult")}</Link>}
      {about.kind === "lesson" && <Link href={linkedPagePath(locale, "lesson", { courseId: about.courseId, lessonId: about.lessonId })}>{t("openLesson")}</Link>}
      <p role="status">{note}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div className={commerce.row}>
        <Button variant="outline" aria-label={`${t(isDone ? "markOpen" : "markDone")}: ${title}`} isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void finish()}>
          {t(isDone ? "markOpen" : "markDone")}
        </Button>
        <Button variant="outline" aria-label={`${t("edit")}: ${title}`} onPress={() => setIsEditing(true)}>
          {t("edit")}
        </Button>
        <Confirm label={t("delete")} question={t("deleteQuestion")} yes={t("deleteYes")} no={t("keep")} isBusy={isPending} onYes={() => void remove()} />
      </div>
    </li>
  );
}

type RevisionStart = Pick<RevisionTask, "title" | "about">;
type RevisionFormProps = {
  item: string;
  task: RevisionTask | null;
  start: RevisionStart;
  onSaved: (task: RevisionTask) => void;
  onClose: () => void;
};

function RevisionForm({ item, task, start, onSaved, onClose }: RevisionFormProps) {
  const t = useTranslations("revision");
  const all = useTranslations();
  const locale = useLocale();
  const [newId] = useState(() => crypto.randomUUID() as string);
  const work = useDraft(item, task?.version ?? 0, { id: newId, title: task?.title ?? start.title, dueOn: task?.dueOn ?? "" });
  const { form, change } = work;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useKeptSave({
    existing: task,
    path: "/revision-tasks",
    reply: revisionTaskSchema,
    lists,
    onRead: onSaved,
    onSaved(saved) {
      work.drop();
      onSaved(saved);
      onClose();
    },
  });
  const save = () => {
    const title = cleanWords(form.title);
    setErrors(title ? {} : { title: all("form.required") });
    if (!title) return;
    const text = { title, dueOn: form.dueOn || null };
    void request.save({ id: form.id, ...text, about: start.about }, { ...text, isDone: task?.isDone ?? false });
  };
  return (
    <KeptForm
      work={work}
      request={request}
      errors={errors}
      label={t("save")}
      onSave={save}
      onClose={onClose}
      other={
        task && (
          <p>
            {task.title}
            {task.dueOn && ` · ${shownDay(locale, momentOf(task.dueOn))}`}
          </p>
        )
      }
    >
      <TextField autoFocus name="title" maxLength={200} label={t("what")} value={form.title} onChange={(title) => change({ title })} />
      <TextField name="dueOn" type="date" label={t("day")} optional={all("form.optional")} value={form.dueOn} onChange={(dueOn) => change({ dueOn })} />
    </KeptForm>
  );
}

/** A button beside a mistake or a result that puts it on the list. */
export function PlanRevision({ from, start, onSaved }: { from: string; start: RevisionStart; onSaved?: (task: RevisionTask) => void }) {
  const t = useTranslations("revision");
  const locale = useLocale();
  const [step, setStep] = useState<"closed" | "open" | "saved">("closed");
  if (step === "open") {
    return (
      <RevisionForm
        item={`revision from ${from}`}
        task={null}
        start={start}
        onSaved={(task) => {
          setStep("saved");
          onSaved?.(task);
        }}
        onClose={() => setStep((now) => (now === "saved" ? now : "closed"))}
      />
    );
  }
  return (
    <div className={commerce.row}>
      <Button variant="outline" onPress={() => setStep("open")}>
        {t("plan")}
      </Button>
      <span role="status">{step === "saved" && (onSaved ? t("planned") : <Link href={destinationPath(locale, "student", "mistakeBook")}>{t("planned")}</Link>)}</span>
    </div>
  );
}
