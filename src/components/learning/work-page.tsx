"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { maximumWorkVersions, studentTaskSchema, type StudentTask } from "../../contracts/marking";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Confirm, Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { AddFiles, AttachedFiles } from "./attached-files";
import { ClosedWork, NotKept } from "./closed-work";
import { draftKeeperOf, isSameWork, taskPath, workUpload, type DraftKeeper, type KeptDraft } from "./draft-keeper";
import exam from "./exam.module.css";
import { QuestionText } from "./question-text";
import question from "./question.module.css";
import { StudentFrame } from "./student-frame";
import { uploadOf, uploads } from "./uploads";
import { WorkTimer } from "./work-timer";
import { WorkVersions } from "./work-versions";
import { WritingCount } from "./writing-count";

/** P24 and P25. One task: what it asks, the student's draft, and every version they handed in. */
export function WorkPage({ taskId }: { taskId: string }) {
  return <WorkLoader key={taskId} taskId={taskId} />;
}

function WorkLoader({ taskId }: { taskId: string }) {
  const t = useTranslations("work");
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn(withQuery(taskPath(taskId), { locale }), studentTaskSchema);
  if (failure?.code === "NOT_FOUND") return <ClosedWork taskId={taskId} />;
  const kind = data?.kind ?? "essay";
  const list = { href: destinationPath(locale, "student", kind === "essay" ? "writingStudio" : "assignments"), label: t(`back.${kind}`) };
  return (
    <StudentFrame
      title={data?.title ?? t("title")}
      {...(data && { back: list })}
      gone={{ title: t("gone"), message: t("goneHelp"), ...list }}
      isLoading={!data && !failure}
      // What is on the page stays while a second look fails.
      failure={data ? null : failure}
      onRetry={() => void reload()}
    >
      {data && <Work task={data} onChanged={set} reload={reload} />}
    </StudentFrame>
  );
}

type WorkProps = { task: StudentTask; onChanged: (task: StudentTask) => void; reload: () => unknown };

function Work({ task, onChanged, reload }: WorkProps) {
  const t = useTranslations("work");
  const all = useTranslations();
  const locale = useLocale();
  const { id, draft, versions, criteria, guide, exampleAnswer, prompt, files, dueAt, late, length, minutes } = task;
  const [keeper] = useState(() => draftKeeperOf(id, draft, locale));
  useEffect(() => keeper.take(draft), [keeper, draft]);
  const kept = useStore(keeper.store);
  useEffect(() => {
    window.addEventListener("online", keeper.hurry);
    return () => window.removeEventListener("online", keeper.hurry);
  }, [keeper]);
  // The task was read before the first save.
  const state = task.state === "notStarted" && kept.revision > 0 ? "draft" : task.state;
  return (
    <>
      <div className={commerce.stack}>
        <p className={commerce.note}>{task.courseTitle}</p>
        <div className={commerce.row}>
          <StateBadge look={state === "submitted" || state === "marked" ? "good" : "wait"}>{all(`myTasks.state.${state}`)}</StateBadge>
          {dueAt && <span>{t("due", { time: shownMoment(locale, dueAt) })}</span>}
        </div>
        {dueAt && <p className={commerce.note}>{t(`late.${late}`)}</p>}
      </div>
      <Section title={t("asked")}>
        <QuestionText blocks={prompt} />
        <AttachedFiles title={t("askedFiles")} ids={files.map((file) => file.id)} />
        {length && <p className={commerce.note}>{t("length", length)}</p>}
        <details className={commerce.fold} open={versions.length === 0}>
          <summary>{t("criteria")}</summary>
          <ul className={question.options}>
            {criteria.map(({ id: criterionId, name, maximum, description }) => (
              <li key={criterionId}>
                <strong>{name}</strong> <span className={commerce.note}>{all("paper.marks", { count: maximum })}</span>
                <QuestionText blocks={description} />
              </li>
            ))}
          </ul>
        </details>
      </Section>
      {guide && (
        <Section title={t("afterwards")}>
          <div className={question.answer}>
            {guide.length > 0 ? <QuestionText blocks={guide} /> : <p>{t("noGuide")}</p>}
          </div>
          {exampleAnswer && exampleAnswer.length > 0 && (
            <details className={commerce.fold}>
              <summary>{t("example")}</summary>
              <QuestionText blocks={exampleAnswer} />
            </details>
          )}
        </Section>
      )}
      <Section title={t("yours")}>
        {minutes !== null && <WorkTimer keeper={keeper} minutes={minutes} />}
        <Draft task={task} keeper={keeper} kept={kept} />
        <HandIn task={task} keeper={keeper} kept={kept} onChanged={onChanged} reload={reload} />
      </Section>
      {versions.length > 0 && <WorkVersions task={task} kept={kept} onChanged={onChanged} />}
    </>
  );
}

function Draft({ task: { id, canAttach }, keeper, kept }: { task: StudentTask; keeper: DraftKeeper; kept: KeptDraft }) {
  const t = useTranslations("work");
  if (kept.isGone) return <NotKept writing={kept} />;
  if (kept.state === "conflict" && kept.other) return <BothDrafts mine={kept} other={kept.other} onChoose={(which) => keeper.choose(which)} />;
  return (
    <>
      <TextField name="plan" label={t("plan")} help={t("planHelp")} rows={4} value={kept.plan} onChange={(plan) => keeper.change({ plan }, true)} />
      <TextField name="text" label={t("text")} help={t("textHelp")} rows={16} value={kept.text} onChange={(text) => keeper.change({ text }, true)} />
      <div className={commerce.row}>
        <WritingCount text={kept.text} />
        <SaveState kept={kept} />
      </div>
      {(kept.state === "tooLong" || kept.state === "refused") && (
        <p role="alert" className={`${commerce.box} ${commerce.warning}`}>
          {t(kept.state)}
        </p>
      )}
      {(canAttach || kept.fileIds.length > 0) && (
        <AddFiles uploadId={workUpload(id)} ids={kept.fileIds} onChange={(fileIds) => keeper.change({ fileIds })} receive={keeper.addFile} />
      )}
    </>
  );
}

function SaveState({ kept }: { kept: KeptDraft }) {
  const t = useTranslations("work");
  const isStuck = kept.state === "tooLong" || kept.state === "refused";
  return (
    <p role="status" className={exam.saved} data-look={kept.isCutOff || isStuck ? "wait" : undefined}>
      {kept.state === "waiting" ? t(kept.isCutOff ? "cutOff" : "saving") : isStuck ? t("notSaved") : kept.revision > 0 ? t("saved") : t("savesItself")}
    </p>
  );
}

type Shown = Pick<KeptDraft, "text" | "plan" | "fileIds">;

/** Two tabs or devices wrote something else. The student chooses. */
function BothDrafts({ mine, other, onChoose }: { mine: Shown; other: Shown; onChoose: (which: "mine" | "other") => void }) {
  const t = useTranslations("work");
  const words = useTranslations("exam");
  return (
    <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
      <strong>{t("twoDrafts")}</strong>
      <div className={exam.two}>
        {([["mine", mine], ["other", other]] as const).map(([which, shown]) => (
          <div key={which} className={question.answer}>
            <strong>{words(which)}</strong>
            {mine.plan !== other.plan && (
              <p className={question.words}>
                {t("plan")}: {shown.plan || t("nothing")}
              </p>
            )}
            <p className={question.words}>{shown.text || t("nothing")}</p>
            <AttachedFiles ids={shown.fileIds} />
            <div>
              <Button variant="outline" onPress={() => onChoose(which)}>
                {words(which === "mine" ? "keepMine" : "takeOther")}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type HandInProps = WorkProps & { keeper: DraftKeeper; kept: KeptDraft };

/** What keeps the work from being handed in. The server has the last word. */
function reasonAgainst({ task, kept }: Pick<HandInProps, "task" | "kept">, isUploading: boolean, looksLate: boolean) {
  const { state, versions, canSubmit, late, draft } = task;
  const [newest] = versions;
  if (state === "beingMarked") return "beingMarked";
  if (versions.length >= maximumWorkVersions) return "most";
  if (kept.state === "conflict") return "chooseFirst";
  if (kept.state === "tooLong" || kept.state === "refused") return "notSavedYet";
  if (isUploading) return "uploading";
  if (kept.paragraphs.length === 0 && kept.fileIds.length === 0) return "empty";
  if (newest && isSameWork(kept, { paragraphs: newest.paragraphs, fileIds: newest.files.map(({ id }) => id) })) return "same";
  // The reply to the last save is newer than the task. When neither knows, the server decides.
  const isAllowed = kept.revision === draft.revision ? canSubmit : (kept.canSubmit ?? true);
  // This computer's clock can be wrong, so it only chooses the words.
  if (kept.state === "saved" && !isAllowed) return looksLate && late === "refuse" ? "tooLate" : "notNow";
  return null;
}

function HandIn({ task, keeper, kept, onChanged, reload }: HandInProps) {
  const t = useTranslations("work");
  const locale = useLocale();
  const { send, isPending, failure, setFailure, waitSeconds } = useRequest();
  const [isWaiting, setIsWaiting] = useState(false);
  const [problem, setProblem] = useState<"notArrived" | "refusedNow" | null>(null);
  const [said, setSaid] = useState("");
  const [openedAt] = useState(() => Date.now());
  const { id, dueAt, versions, markedBy } = task;
  const isFirst = versions.length === 0;
  const upload = uploadOf(useStore(uploads), workUpload(id))?.[1];
  const isUploading = upload !== undefined && upload.step !== "failed" && upload.step !== "refused";
  const reason = reasonAgainst({ task, kept }, isUploading, dueAt !== null && Date.parse(dueAt) < openedAt);
  if (kept.isGone) return null;
  const submit = async () => {
    if (isWaiting || isPending) return;
    setSaid("");
    setProblem(null);
    setFailure(null);
    setIsWaiting(true);
    // Only what is on the server can be handed in.
    const hasArrived = await keeper.settled();
    setIsWaiting(false);
    if (!hasArrived) return setProblem("notArrived");
    const { revision } = keeper.store.get();
    const result = await send({ method: "POST", path: withQuery(`${taskPath(id)}/submit`, { locale }), body: { revision }, reply: studentTaskSchema, isKeyed: true });
    if (result?.ok) {
      onChanged(result.data);
      setSaid(t("handedIn", { number: result.data.versions[0]?.number ?? 1 }));
      return;
    }
    const code = result?.failure.code;
    if (code !== "ACTION_FORBIDDEN" && code !== "CONFLICT" && code !== "VALIDATION_FAILED") return;
    setFailure(null);
    setProblem("refusedNow");
    reload();
  };
  const label = t(isFirst ? "handIn" : "handInAgain");
  const isBusy = isWaiting || isPending;
  return (
    <div className={commerce.stack}>
      {reason ? (
        <p className={commerce.note}>{t(`cannot.${reason}`)}</p>
      ) : (
        <>
          {markedBy === "self" && <p className={commerce.note}>{t(isFirst ? "handInHelp" : "handInAgainHelp")}</p>}
          <div>
            {isFirst ? (
              <Confirm label={label} question={t("handInQuestion")} yes={t("handInYes")} no={t("goOn")} isBusy={isBusy} onYes={() => void submit()} />
            ) : (
              <Button variant="primary" isBusy={isBusy} isDisabled={waitSeconds > 0} onPress={() => void submit()}>
                {label}
              </Button>
            )}
          </div>
        </>
      )}
      {problem && (
        <p role="alert" className={`${commerce.box} ${commerce.warning}`}>
          {t(problem)}
        </p>
      )}
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Said>{said}</Said>
    </div>
  );
}
