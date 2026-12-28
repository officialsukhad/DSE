"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { FileTrigger } from "react-aria-components";
import { filePurposes, type FilePurpose, type FileRecord } from "../../contracts/materials";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import styles from "./learning.module.css";
import { checkAgain, forgetUpload, sendAgain, sendFile, uploads, wrongWith, type UploadState } from "./uploads";

const endings = {
  document: ".pdf",
  questionPicture: ".jpg,.jpeg,.png,.webp",
  taskFile: ".pdf,.jpg,.jpeg,.png,.webp",
  questionImport: ".csv",
  studentWork: ".pdf,.jpg,.jpeg,.png,.webp",
  doubtPicture: ".jpg,.jpeg,.png,.webp",
  sitePicture: ".jpg,.jpeg,.png,.webp",
  settlementStatement: ".csv",
  shopifyOrders: ".csv",
} as const satisfies Record<FilePurpose, string>;

type FileUploadProps = {
  /** Names this upload on the site, such as the document it is for. It goes on while its page is closed. */
  id: string;
  purpose: FilePurpose;
  /** The words of the button. */
  label: string;
  isDisabled?: boolean;
} & (
  | { onReady: (file: FileRecord) => void; receive?: never }
  /** For work that is kept outside the page: it gets the file also when the student has moved on. */
  | { receive: (file: FileRecord) => void; onReady?: never }
);

/** What the upload with this name is doing, if there is one. */
export function useUpload(id: string): UploadState | undefined {
  return useStore(uploads)[`${useWorkspaceViewer()?.id} ${id}`];
}

/** A button that sends one file, with real progress and what the server found. */
export function FileUpload({ id, purpose, label, isDisabled = false, onReady, receive }: FileUploadProps) {
  const t = useTranslations("files");
  const key = `${useWorkspaceViewer()?.id} ${id}`;
  const state = useStore(uploads)[key];
  const [wrong, setWrong] = useState<ReturnType<typeof wrongWith>>(null);
  const megabytes = filePurposes[purpose].maximumBytes / 1024 / 1024;

  useEffect(() => {
    if (state?.step !== "ready" || !onReady) return;
    forgetUpload(key);
    onReady(state.file);
  }, [state, key, onReady]);

  const isBusy = state !== undefined && !["failed", "refused", "slow"].includes(state.step);
  return (
    <div className={styles.upload}>
      {!isBusy && (
        <div className={styles.row}>
          <FileTrigger
            acceptedFileTypes={endings[purpose].split(",")}
            onSelect={(files) => {
              const file = files?.[0];
              if (!file) return;
              const found = wrongWith(purpose, file);
              setWrong(found);
              if (found) forgetUpload(key);
              else sendFile(key, purpose, file, receive);
            }}
          >
            <Button variant="outline" isDisabled={isDisabled}>
              {label}
            </Button>
          </FileTrigger>
          <span className={styles.note}>{t(`allowed.${purpose}`, { megabytes })}</span>
        </div>
      )}
      <div role="alert">{wrong && !state && <p className={styles.problem}>{t(`refused.${wrong}`)}</p>}</div>
      <UploadProgress uploadKey={key} state={state} />
    </div>
  );
}

/** What an upload is doing, and what the person can do about it. */
export function UploadProgress({ uploadKey, state }: { uploadKey: string; state: UploadState | undefined }) {
  const t = useTranslations();
  const cancel = <Button onPress={() => forgetUpload(uploadKey)}>{t("files.cancel")}</Button>;
  const percent = state?.step === "sending" ? state.percent : state?.step === "checking" ? 100 : 0;
  return (
    <div className={styles.upload} hidden={!state || state.step === "ready" || state.step === "sent"}>
      {(state?.step === "starting" || state?.step === "sending" || state?.step === "checking") && (
        <>
          <p className={styles.name}>{state.name}</p>
          <progress className={styles.progress} max={100} value={percent} aria-label={t("files.progress", { name: state.name })} />
          <div className={styles.row}>
            <span className={styles.note}>
              {state.step === "sending" ? t("files.sending", { percent: state.percent }) : t(`files.${state.step}`)}
            </span>
            {cancel}
          </div>
          <p className={styles.note}>{t("files.keepOpen")}</p>
        </>
      )}
      {/* The number would be read out at every step, so only the stages are. */}
      <p role="status" className={styles.hidden}>
        {state && (state.step === "sending" ? t("files.started", { name: state.name }) : state.step === "checking" ? t("files.checking") : "")}
      </p>
      {state?.step === "failed" &&
        (state.failure ? (
          <FormProblem failure={state.failure} waitSeconds={0} />
        ) : (
          <p role="alert" className={styles.problem}>
            {t("files.notSent", { name: state.name })}
          </p>
        ))}
      {state?.step === "refused" && (
        <p role="alert" className={styles.problem}>
          {state.name}: {t(`files.refused.${state.because}`)}
        </p>
      )}
      {state?.step === "slow" && (
        <div className={styles.row}>
          <p role="status">{t("files.slow", { name: state.name })}</p>
          <Button variant="outline" onPress={() => checkAgain(uploadKey)}>
            {t("files.look")}
          </Button>
          {cancel}
        </div>
      )}
      {state?.step === "failed" && (
        <div className={styles.row}>
          <Button variant="outline" onPress={() => sendAgain(uploadKey)}>
            {t("action.tryAgain")}
          </Button>
          {cancel}
        </div>
      )}
    </div>
  );
}
