"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { importColumns, maximumImportRows, optionalImportColumns, questionImportSchema, questionImportsResponseSchema, type QuestionImport } from "../../contracts/assessment";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { Confirm, OwnList, Said, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { Action } from "../operations/action";
import styles from "../publishing/publishing.module.css";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { useLearningOptions } from "./course-items";
import { exampleCsv, reportCsv, saveText } from "./csv";
import { FileUpload } from "./file-upload";
import tables from "./table.module.css";

const importPath = (id: string): `/${string}` => `/question-imports/${encodeURIComponent(id)}`;
const lookAgainSeconds = 3;

/** P14c. Files of questions that the tutor brought in. */
export function ImportsPage() {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["bankQuestion.import"]}>
      <StaffFrame title={t("imports.title")} intro={t("imports.intro")} backHref={destinationPath(locale, "tutor", "questionBank")}>
        <NewImport />
        <Format />
        <section className={styles.section}>
          <h2>{t("imports.earlier")}</h2>
          <OwnList path="/question-imports" reply={questionImportsResponseSchema} label={t("imports.earlier")} empty={<p>{t("imports.none")}</p>}>
            {(one) => (
              <li key={one.id} className={styles.item}>
                <div className={styles.itemText}>
                  <Link href={linkedPagePath(locale, "questionImport", { importId: one.id })}>{one.fileName}</Link>
                  <div className={styles.row}>
                    <ImportState state={one.state} />
                    <span className={styles.note}>{shownMoment(locale, one.createdAt)}</span>
                  </div>
                </div>
              </li>
            )}
          </OwnList>
        </section>
      </StaffFrame>
    </NeedsPermission>
  );
}

function ImportState({ state }: { state: QuestionImport["state"] }) {
  const t = useTranslations("imports");
  return <StateBadge look={state === "committed" ? "good" : state === "reversed" ? undefined : "wait"}>{t(`state.${state}`)}</StateBadge>;
}

function NewImport() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const options = useLearningOptions();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [fileId, setFileId] = useState<string | null>(null);
  const check = async (id: string) => {
    setFileId(id);
    const result = await send({ method: "POST", path: "/question-imports", body: { fileId: id }, reply: questionImportSchema, isKeyed: true });
    if (result?.ok) router.push(linkedPagePath(locale, "questionImport", { importId: result.data.id }));
  };
  if (options && !options.canUploadFiles) return <p>{t("files.off")}</p>;
  return (
    <div className={styles.stack}>
      <p className={styles.note}>{t("imports.nothingYet")}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {fileId && (isPending || failure) ? (
        <div>
          <Button variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void check(fileId)}>
            {t(isPending ? "imports.checking" : "action.tryAgain")}
          </Button>
        </div>
      ) : (
        <FileUpload id="question import" purpose="questionImport" label={t("imports.choose")} isDisabled={!options} onReady={({ id }) => void check(id)} />
      )}
    </div>
  );
}

function Format() {
  const t = useTranslations("imports");
  return (
    <details className={styles.fold}>
      <summary>{t("format")}</summary>
      <div className={styles.stack}>
        <p>{t("formatIntro", { max: maximumImportRows })}</p>
        <div className={tables.scroll} role="region" aria-label={t("format")} tabIndex={0}>
          <table className={tables.table}>
            <thead>
              <tr>
                <th scope="col">{t("column")}</th>
                <th scope="col">{t("holds")}</th>
              </tr>
            </thead>
            <tbody>
              {[...importColumns, ...optionalImportColumns].map((column) => (
                <tr key={column}>
                  <th scope="row">
                    <code>{column}</code>
                  </th>
                  <td>{t(`columns.${column}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <Button variant="outline" onPress={() => saveText("questions-example.csv", exampleCsv)}>
            {t("example")}
          </Button>
        </div>
      </div>
    </details>
  );
}

/** One file: what was found in it, and whether its questions are in the bank. */
export function ImportPage({ importId }: { importId: string }) {
  return (
    <NeedsPermission anyOf={["bankQuestion.import"]}>
      <ImportLoader key={importId} importId={importId} />
    </NeedsPermission>
  );
}

function ImportLoader({ importId }: { importId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn(importPath(importId), questionImportSchema);
  const isChecking = data?.state === "checking";
  useEffect(() => {
    if (!isChecking) return;
    const again = setInterval(() => void reload(), lookAgainSeconds * 1000);
    return () => clearInterval(again);
  }, [isChecking, reload]);
  return (
    <StaffFrame
      title={data?.fileName ?? t("imports.title")}
      intro={
        data && (
          <div className={styles.row}>
            <ImportState state={data.state} />
            <span className={styles.note}>{shownMoment(locale, data.createdAt)}</span>
          </div>
        )
      }
      backHref={linkedPagePath(locale, "questionImports")}
      isLoading={!data && !failure}
      failure={data ? null : failure}
      onRetry={() => void reload()}
    >
      {data && <ImportReport found={data} onChanged={set} reload={() => void reload()} />}
    </StaffFrame>
  );
}

type ReportProps = { found: QuestionImport; onChanged: (found: QuestionImport) => void; reload: () => void };

function ImportReport({ found, onChanged, reload }: ReportProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [said, setSaid] = useState("");
  const { id, version, state, counts, problems, hash, canCommit, canReverse, fileName } = found;
  const act = async (action: "commit" | "reverse") => {
    setSaid("");
    const result = await send({
      method: "POST",
      path: `${importPath(id)}/${action}`,
      body: { version, ...(action === "commit" && { hash }) },
      reply: questionImportSchema,
      isKeyed: true,
    });
    if (result?.ok) {
      onChanged(result.data);
      setSaid(t(action === "commit" ? "imports.committed" : "imports.reversed", { count: counts.valid }));
    } else if (result?.failure.code === "CONFLICT") reload();
  };
  if (state === "checking") return <p role="status">{t("imports.stillChecking")}</p>;
  if (state === "unreadable") return <p className={`${styles.box} ${styles.wrong}`}>{t("imports.unreadable")}</p>;
  return (
    <>
      <dl className={tables.counts}>
        {(["valid", "duplicate", "warning", "rejected"] as const).map((kind) => (
          <div key={kind}>
            <dt>{t(`imports.count.${kind}`)}</dt>
            <dd>{counts[kind]}</dd>
          </div>
        ))}
      </dl>
      {state === "checked" && (
        <>
          <p>{t(counts.rejected > 0 ? "imports.fixFirst" : canCommit ? "imports.canCommit" : "imports.nothingNew")}</p>
          {canCommit && (
            <div>
              <Button variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void act("commit")}>
                {t("imports.commit", { count: counts.valid })}
              </Button>
            </div>
          )}
        </>
      )}
      {state === "committed" && <Link href={destinationPath(locale, "tutor", "questionBank")}>{t("imports.toBank")}</Link>}
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Said>{said}</Said>
      {problems.length > 0 && (
        <section className={styles.section}>
          <h2>{t("imports.problems")}</h2>
          <div className={tables.scroll} role="region" aria-label={t("imports.problems")} tabIndex={0}>
            <table className={tables.table}>
              <thead>
                <tr>
                  <th scope="col">{t("imports.line")}</th>
                  <th scope="col">{t("imports.column")}</th>
                  <th scope="col">{t("imports.problemHead")}</th>
                </tr>
              </thead>
              <tbody>
                {problems.map(({ line, column, problem, isWarning }, index) => (
                  <tr key={index}>
                    <td>{line}</td>
                    <td>{column ? <code>{column}</code> : "–"}</td>
                    <td>
                      {isWarning && <strong>{t("imports.warning")} </strong>}
                      {t(`imports.problem.${problem}`)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <Button
              variant="outline"
              onPress={() =>
                saveText(
                  `report-${fileName}`,
                  reportCsv(
                    [t("imports.line"), t("imports.column"), t("imports.kind"), t("imports.problemHead")],
                    problems.map(({ line, column, problem, isWarning }) => [String(line), column ?? "", t(isWarning ? "imports.isWarning" : "imports.isRejected"), t(`imports.problem.${problem}`)]),
                  ),
                )
              }
            >
              {t("imports.report")}
            </Button>
          </div>
        </section>
      )}
      {state === "committed" && (
        <section className={styles.section}>
          <h2>{t("staffGame.title")}</h2>
          <Action
            id={`offer import ${id}`}
            label={t("staffGame.offerImport")}
            intro={t("staffGame.offerImportHelp")}
            call={() => ({ path: "/game-questions", body: { from: "import", importId: id } })}
            onDone={() => setSaid(t("staffGame.importOffered"))}
            explain={({ code }) => (code === "ACTION_FORBIDDEN" || code === "VALIDATION_FAILED" ? t("staffGame.notOffered") : undefined)}
          />
          <Link href={`${destinationPath(locale, "tutor", "dailyGame")}?import=${id}`}>{t("staffGame.seeOffered")}</Link>
        </section>
      )}
      {canReverse && (
        <section className={styles.section}>
          <h2>{t("imports.reverseTitle")}</h2>
          <p>{t("imports.reverseIntro")}</p>
          <div>
            <Confirm
              label={t("imports.reverse")}
              question={t("imports.reverseQuestion")}
              yes={t("imports.reverseYes")}
              no={t("imports.keep")}
              isBusy={isPending}
              onYes={() => void act("reverse")}
            />
          </div>
        </section>
      )}
    </>
  );
}
