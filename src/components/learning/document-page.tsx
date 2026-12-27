"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { contentLanguages, managedDocumentSchema, saveDocumentRequestSchema, type FileRecord, type ManagedDocument } from "../../contracts/materials";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay } from "../catalogue/format";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { DraftForm } from "../publishing/draft-form";
import { BothField, choicesOf } from "../publishing/fields";
import { shownIn, type Both } from "../publishing/form-values";
import type { Problem } from "../publishing/problems";
import styles from "../publishing/publishing.module.css";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { useDraft } from "../publishing/use-draft";
import { ItemActions, ItemState, useLearningOptions } from "./course-items";
import { DocumentView } from "./document-view";
import { FileUpload } from "./file-upload";
import { usePdf } from "./pdf";

const documentPath = (id: string): `/${string}` => `/managed-documents/${encodeURIComponent(id)}`;

/** P13b, for tutors. One set of notes: its file, names and versions. */
export function DocumentPage({ documentId }: { documentId: string }) {
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <DocumentLoader key={documentId} documentId={documentId} />
    </NeedsPermission>
  );
}

function DocumentLoader({ documentId }: { documentId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn(documentPath(documentId), managedDocumentSchema);
  return (
    <StaffFrame
      title={data ? shownIn(locale, data.title) : t("documents.title")}
      intro={data && <ItemState item={data} />}
      backHref={destinationPath(locale, "tutor", "digitalNotes")}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && <DocumentEditor document={data} onChanged={set} reload={() => void reload()} />}
    </StaffFrame>
  );
}

type DocumentForm = { title: Both; language: ManagedDocument["language"]; file: FileRecord | null };
type EditorProps = { document: ManagedDocument; onChanged: (document: ManagedDocument) => void; reload: () => void };

function DocumentEditor({ document, onChanged, reload }: EditorProps) {
  const t = useTranslations();
  const locale = useLocale();
  const options = useLearningOptions();
  const { id, version, title, language, file, versions, archived, latest } = document;
  const savedForm = useMemo<DocumentForm>(() => ({ title, language, file }), [title, language, file]);
  const work = useDraft<DocumentForm>(`document ${id}`, version, savedForm);
  const { form, change } = work;
  // The server does not count the pages of a new file. So the file is opened, which also shows it.
  const opened = usePdf(form.file?.id ?? null);
  const pages = form.file ? (opened.pdf?.numPages ?? (form.file.id === file?.id ? document.pages : null)) : null;

  const check = (typed: DocumentForm): { content: { title: Both; language: string; fileId: string | null; pages: number | null } } | { problems: Problem[] } => {
    const problems: Problem[] = [];
    for (const name of contentLanguages) {
      const field = { name: `title.${name}`, label: t("publishing.inLanguage", { field: t("courseEditor.field.title"), language: t(`publishing.language.${name}`) }) };
      if (!typed.title[name].trim()) problems.push({ ...field, message: t("form.required") });
      else if (typed.title[name].trim().length > 200) problems.push({ ...field, message: t("form.tooLong", { max: 200 }) });
    }
    if (typed.file && !pages) problems.push({ name: "file", label: t("documents.file"), message: t(opened.failure ? `pdf.${opened.failure}` : "documents.counting") });
    const content = { title: typed.title, language: typed.language, fileId: typed.file?.id ?? null, pages };
    if (problems.length === 0 && !saveDocumentRequestSchema.safeParse({ ...content, version: 1, change: "" }).success) {
      problems.push({ name: "title.en", label: t("courseEditor.field.title"), message: t("form.invalidFormat") });
    }
    return problems.length > 0 ? { problems } : { content };
  };
  const checked = check(form);
  return (
    <>
      {archived ? (
        <p>{t("publishing.cannotEdit")}</p>
      ) : (
        <DraftForm
          work={work}
          request={(content) => ({ method: "PUT", path: documentPath(id), body: { version, change: "", ...(content as object) } })}
          reply={managedDocumentSchema}
          check={check}
          refused={(fields) => fields.map(({ path }) => ({ name: path === "fileId" ? "file" : path, label: t("documents.file"), message: t("documents.fileRefused") }))}
          onSaved={onChanged}
          onOutdated={reload}
        >
          <BothField name="title" label={t("courseEditor.field.title")} value={form.title} onChange={(next) => change({ title: next })} />
          <Select
            name="language"
            label={t("documents.inWhich")}
            placeholder={t("publishing.choose")}
            options={choicesOf(contentLanguages, (key) => t(`documents.language.${key}`))}
            value={form.language}
            onChange={(key) => change({ language: key as DocumentForm["language"] })}
          />
          <div role="group" aria-label={t("documents.file")} className={styles.box}>
            <strong>{t("documents.file")}</strong>
            <p>
              {form.file ? form.file.name : t("documents.noFile")}
              {pages && ` · ${t("documents.pages", { count: pages })}`}
            </p>
            {options && !options.canUploadFiles ? (
              <p>{t("files.off")}</p>
            ) : (
              <FileUpload
                id={`document ${id}`}
                purpose="document"
                label={t(form.file ? "documents.replace" : "documents.choose")}
                isDisabled={!options}
                onReady={(ready) => change({ file: ready })}
              />
            )}
          </div>
        </DraftForm>
      )}
      <ItemActions
        item={document}
        path={`${documentPath(id)}/actions`}
        reply={managedDocumentSchema}
        isUnsaved={work.isChanged}
        missing={form.file ? null : t("documents.needsFile")}
        {...(latest !== null && {
          finish: (
            <FinishWithChange
              document={document}
              isDisabled={work.isChanged || !("content" in checked)}
              content={"content" in checked ? checked.content : null}
              onChanged={onChanged}
              reload={reload}
            />
          ),
        })}
        onChanged={onChanged}
        onOutdated={reload}
      />
      {form.file && (
        <section className={styles.section}>
          <h2>{t("publishing.preview")}</h2>
          <DocumentView pdf={opened.pdf} failure={opened.failure} reload={opened.reload} />
        </section>
      )}
      {versions.length > 0 && (
        <section className={styles.section}>
          <h2>{t("items.versions")}</h2>
          <ul className={styles.list}>
            {versions.map(({ number, pages: count, finishedAt, change: words }) => (
              <li key={number}>
                <strong>{t("items.version", { number })}</strong> · {t("documents.pages", { count })} · {shownDay(locale, finishedAt)}
                {words && <p className={styles.note}>{words}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

type FinishProps = {
  document: ManagedDocument;
  isDisabled: boolean;
  content: object | null;
  onChanged: (document: ManagedDocument) => void;
  reload: () => void;
};

/**
 * What is new is asked at the end, and saved just before the version is finished. The server keeps it with the draft, but its
 * reply does not have it, so a field above could not show what is saved.
 */
function FinishWithChange({ document: { id, version, latest }, isDisabled, content, onChanged, reload }: FinishProps) {
  const t = useTranslations();
  const { values, change, reset } = useFormDraft(`finish ${id}`, { words: "" });
  const { send, isPending, failure, waitSeconds } = useRequest();
  const finish = async () => {
    const saved = await send({ method: "PUT", path: documentPath(id), body: { ...content, version, change: values.words.trim() }, reply: managedDocumentSchema });
    if (saved?.ok) {
      onChanged(saved.data);
      const done = await send({ method: "POST", path: `${documentPath(id)}/actions`, body: { action: "finish", version: saved.data.version }, reply: managedDocumentSchema, isKeyed: true });
      if (done?.ok) {
        reset();
        onChanged(done.data);
      } else if (done?.failure.code === "CONFLICT") reload();
    } else if (saved?.failure.code === "CONFLICT") reload();
  };
  return (
    <div className={styles.stack}>
      <TextField
        label={t("documents.change")}
        optional={t("form.optional")}
        help={t("documents.changeHelp")}
        maxLength={300}
        value={values.words}
        onChange={(words) => change({ words: words.replaceAll(/\s*\n\s*/g, " ") })}
      />
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div>
        <Button variant="outline" isBusy={isPending} isDisabled={isDisabled || waitSeconds > 0} onPress={() => void finish()}>
          {t("items.finish", { number: (latest ?? 0) + 1 })}
        </Button>
      </div>
    </div>
  );
}
