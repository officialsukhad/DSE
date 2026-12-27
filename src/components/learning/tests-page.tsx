"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { z } from "zod";
import { managedTestSchema, managedTestsResponseSchema, testKinds, type TestContent } from "../../contracts/assessment";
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
import { titleProblems } from "./title-problems";

type Row = z.infer<typeof managedTestsResponseSchema>["items"][number];

/** P15a. The tests and practice sets of the tutor's courses. */
export function TestsPage() {
  const t = useTranslations("tests");
  return (
    <CourseItemsPage
      title={t("title")}
      intro={t("intro")}
      permission="course.edit"
      path="/managed-tests"
      reply={managedTestsResponseSchema}
      none={t("none")}
      create={(courseId) => <NewTest courseId={courseId} />}
    >
      {(test) => <TestRow key={test.id} test={test} />}
    </CourseItemsPage>
  );
}

function TestRow({ test }: { test: Row }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <li className={styles.item}>
      <div className={styles.itemText}>
        <Link href={linkedPagePath(locale, "tutorTest", { testId: test.id })}>{shownIn(locale, test.title)}</Link>
        <span className={styles.note}>
          {t(`tests.kinds.${test.kind}`)} · {t("tests.questions", { count: test.questions })} · {t("paper.marks", { count: test.marks })}
        </span>
        <ItemState item={test} />
      </div>
    </li>
  );
}

const nothing = { en: "", "zh-HK": "" };
const emptyTest = (title: TestContent["title"], kind: TestContent["kind"]): TestContent => ({
  title,
  kind,
  instructions: { en: null, "zh-HK": null },
  minutes: null,
  attempts: null,
  shuffle: false,
  writtenMarkedBy: "self",
  questions: [],
});

function NewTest({ courseId }: { courseId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { values, change, reset } = useFormDraft("new-test", { isOpen: false, title: nothing, kind: "practice" as TestContent["kind"] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, waitSeconds } = useRequest();
  if (!values.isOpen) {
    return (
      <Button variant="primary" onPress={() => change({ isOpen: true })}>
        {t("tests.add")}
      </Button>
    );
  }
  const create = async () => {
    const problems = titleProblems(t, values.title);
    setErrors(Object.fromEntries(problems.map(({ name, message }) => [name, message])));
    if (problems.length > 0) return;
    const result = await send({ method: "POST", path: "/managed-tests", body: { courseId, content: emptyTest(values.title, values.kind) }, reply: managedTestSchema, isKeyed: true });
    if (!result?.ok) return;
    reset();
    router.push(linkedPagePath(locale, "tutorTest", { testId: result.data.id }));
  };
  return (
    <section aria-label={t("tests.add")} className={styles.box}>
      <h2>{t("tests.add")}</h2>
      <p className={styles.note}>{t("tests.addHelp")}</p>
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
          label={t("tests.kind")}
          help={t("tests.kindHelp")}
          placeholder={t("publishing.choose")}
          options={choicesOf(testKinds, (id) => t(`tests.kinds.${id}`))}
          value={values.kind}
          onChange={(key) => change({ kind: key as TestContent["kind"] })}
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
