"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { contentLanguages, managedDocumentSchema, managedDocumentsResponseSchema, type ManagedDocument } from "../../contracts/materials";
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

/** P13b, for tutors. The notes that belong to their courses. */
export function DocumentsPage() {
  const t = useTranslations();
  return (
    <CourseItemsPage
      title={t("documents.title")}
      intro={t("documents.intro")}
      permission="course.edit"
      path="/managed-documents"
      reply={managedDocumentsResponseSchema}
      none={t("documents.none")}
      create={(courseId) => <NewDocument courseId={courseId} />}
    >
      {(document) => <DocumentRow key={document.id} document={document} />}
    </CourseItemsPage>
  );
}

function DocumentRow({ document }: { document: ManagedDocument }) {
  const t = useTranslations("documents");
  const locale = useLocale();
  const pages = document.versions[0]?.pages;
  return (
    <li className={styles.item}>
      <div className={styles.itemText}>
        <Link href={linkedPagePath(locale, "tutorDocument", { documentId: document.id })}>{shownIn(locale, document.title)}</Link>
        <span className={styles.note}>
          {t(`language.${document.language}`)}
          {pages && ` · ${t("pages", { count: pages })}`}
        </span>
        <ItemState item={document} />
      </div>
    </li>
  );
}

const nothing = { en: "", "zh-HK": "" };

function NewDocument({ courseId }: { courseId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { values, change, reset } = useFormDraft("new-document", { isOpen: false, title: nothing, language: locale as (typeof contentLanguages)[number] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, waitSeconds } = useRequest();
  const { title, language } = values;
  if (!values.isOpen) {
    return (
      <Button variant="primary" onPress={() => change({ isOpen: true })}>
        {t("documents.add")}
      </Button>
    );
  }
  const create = async () => {
    const wrong: Record<string, string> = {};
    for (const name of contentLanguages) {
      if (!title[name].trim()) wrong[`title.${name}`] = t("form.required");
      else if (title[name].trim().length > 200) wrong[`title.${name}`] = t("form.tooLong", { max: 200 });
    }
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const body = { courseId, title, language, fileId: null, pages: null };
    const result = await send({ method: "POST", path: "/managed-documents", body, reply: managedDocumentSchema, isKeyed: true });
    if (!result?.ok) return;
    reset();
    router.push(linkedPagePath(locale, "tutorDocument", { documentId: result.data.id }));
  };
  return (
    <section aria-label={t("documents.add")} className={styles.box}>
      <h2>{t("documents.add")}</h2>
      <p className={styles.note}>{t("documents.addHelp")}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <BothField name="title" label={t("courseEditor.field.title")} value={title} onChange={(next) => change({ title: next })} />
        <Select
          name="language"
          label={t("documents.inWhich")}
          placeholder={t("publishing.choose")}
          options={choicesOf(contentLanguages, (id) => t(`documents.language.${id}`))}
          value={language}
          onChange={(key) => change({ language: key as typeof language })}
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
