"use client";

import { useTranslations } from "next-intl";
import { fileSchema, type FilePurpose } from "../../contracts/materials";
import { useOwn } from "../account/use-own";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { useLearningOptions } from "./course-items";
import { FileUpload } from "./file-upload";
import styles from "./learning.module.css";

const mostFiles = 5;

/** The photos and PDFs that a student added to an answer or a task. */
export function AttachedFiles({ title, ids, onRemove }: { title?: string; ids: readonly string[]; onRemove?: (id: string) => void }) {
  const t = useTranslations("attached");
  if (ids.length === 0) return null;
  return (
    <ul aria-label={title ?? t("title")} className={styles.lines}>
      {ids.map((id) => (
        <AttachedFile key={id} id={id} {...(onRemove && { onRemove: () => onRemove(id) })} />
      ))}
    </ul>
  );
}

function AttachedFile({ id, onRemove }: { id: string; onRemove?: () => void }) {
  const t = useTranslations("attached");
  const path: `/${string}` = `/files/${encodeURIComponent(id)}`;
  const { data, failure } = useOwn(path, fileSchema);
  const name = data?.name ?? t(failure ? "unknown" : "loading");
  return (
    <li>
      {data?.state === "ready" ? (
        <a href={`/api/v1${path}/content`} target="_blank" rel="noreferrer">
          {t("open", { name })}
        </a>
      ) : (
        <span>{name}</span>
      )}
      {onRemove && (
        <Button aria-label={t("removeNamed", { name })} onPress={onRemove}>
          {t("remove")}
        </Button>
      )}
    </li>
  );
}

type AddFilesProps = {
  uploadId: string;
  purpose?: FilePurpose;
  label?: string;
  ids: readonly string[];
  onChange: (ids: string[]) => void;
  /** For work that is kept outside the page. Without it, a finished file waits until this page is open again. */
  receive?: (id: string) => void;
};

/** The files, and a button for one more. */
export function AddFiles({ uploadId, purpose = "studentWork", label, ids, onChange, receive }: AddFilesProps) {
  const t = useTranslations();
  const options = useLearningOptions();
  return (
    <div className={commerce.stack}>
      <AttachedFiles {...(label && { title: label })} ids={ids} onRemove={(id) => onChange(ids.filter((other) => other !== id))} />
      {options && !options.canUploadFiles ? (
        <p className={commerce.note}>{t("files.off")}</p>
      ) : ids.length >= mostFiles ? (
        <p className={commerce.note}>{t("attached.most", { count: mostFiles })}</p>
      ) : (
        <FileUpload
          id={uploadId}
          purpose={purpose}
          label={t("attached.add")}
          isDisabled={!options}
          {...(receive ? { receive: ({ id }) => receive(id) } : { onReady: ({ id }) => onChange([...ids, id]) })}
        />
      )}
    </div>
  );
}
