"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { z } from "zod";
import { managedTaskSchema, managedTasksResponseSchema, taskKinds, type TaskContent } from "../../contracts/marking";
import { linkedPagePath } from "../../contracts/routes";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { BothField, choicesOf } from "../publishing/fields";
import { shownIn } from "../publishing/form-values";
import styles from "../publishing/publishing.module.css";
import { CourseItemsPage, ItemState } from "./course-items";
import { emptyTask } from "./task-form";
import { titleProblems } from "./title-problems";

type Row = z.infer<typeof managedTasksResponseSchema>["items"][number];

/** P15c. The assignments and essays of the tutor's courses. */
export function TasksPage() {
  const t = useTranslations("tasks");
  return (
    <CourseItemsPage
      title={t("title")}
      intro={t("intro")}
      permission="course.edit"
      path="/managed-tasks"
      reply={managedTasksResponseSchema}
      none={t("none")}
      create={(courseId) => <NewTask courseId={courseId} />}
    >
      {(task) => <TaskRow key={task.id} task={task} />}
    </CourseItemsPage>
  );
}

function TaskRow({ task }: { task: Row }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <li className={styles.item}>
      <div className={styles.itemText}>
        <Link href={linkedPagePath(locale, "tutorTask", { taskId: task.id })}>{shownIn(locale, task.title)}</Link>
        <span className={styles.note}>{t(`tasks.kinds.${task.kind}`)}</span>
        <ItemState item={task} />
      </div>
    </li>
  );
}

const nothing = { en: "", "zh-HK": "" };

function NewTask({ courseId }: { courseId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { values, change, reset } = useFormDraft("new-task", { isOpen: false, title: nothing, kind: "essay" as TaskContent["kind"] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, waitSeconds } = useRequest();
  if (!values.isOpen) {
    return (
      <Button variant="primary" onPress={() => change({ isOpen: true })}>
        {t("tasks.add")}
      </Button>
    );
  }
  const create = async () => {
    const problems = titleProblems(t, values.title);
    setErrors(Object.fromEntries(problems.map(({ name, message }) => [name, message])));
    if (problems.length > 0) return;
    const result = await send({ method: "POST", path: "/managed-tasks", body: { courseId, content: emptyTask(values.title, values.kind, locale) }, reply: managedTaskSchema, isKeyed: true });
    if (!result?.ok) return;
    reset();
    router.push(linkedPagePath(locale, "tutorTask", { taskId: result.data.id }));
  };
  return (
    <section aria-label={t("tasks.add")} className={styles.box}>
      <h2>{t("tasks.add")}</h2>
      <p className={styles.note}>{t("tasks.addHelp")}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <BothField name="title" label={t("courseEditor.field.title")} value={values.title} onChange={(title) => change({ title })} />
        <Select
          name="kind"
          label={t("tasks.kind")}
          help={t("tasks.kindHelp")}
          placeholder={t("publishing.choose")}
          options={choicesOf(taskKinds, (id) => t(`tasks.kinds.${id}`))}
          value={values.kind}
          onChange={(key) => change({ kind: key as TaskContent["kind"] })}
        />
        <div className={styles.row}>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("publishing.create")}
          </Button>
          <Button onPress={reset}>{t("action.cancel")}</Button>
        </div>
      </Form>
    </section>
  );
}
