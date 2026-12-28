"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { bankQuestionSchema, difficulties, rightsKinds, type BankQuestion } from "../../contracts/assessment";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import { useOwn } from "../account/use-own";
import { Said } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { ConfirmIdentity, needsConfirming } from "../identity/confirm-identity";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { SubjectField } from "../publishing/course-fields";
import { DraftForm } from "../publishing/draft-form";
import { choicesOf } from "../publishing/fields";
import { moved, OrderedList } from "../publishing/ordered-list";
import styles from "../publishing/publishing.module.css";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { carryDraft, useDraft } from "../publishing/use-draft";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { BothBlocksField } from "./blocks-field";
import { ItemActions, ItemState, useLearningOptions } from "./course-items";
import { optionLetter, partLetter } from "./paper";
import { checkQuestion, missingIn, newOption, newPart, newQuestion, questionFieldName, questionFormOf, refusedQuestion, type PartForm, type QuestionForm } from "./question-form";
import { QuestionPreview } from "./question-view";

const questionPath = (id: string): `/${string}` => `/bank-questions/${encodeURIComponent(id)}`;
/** Stands in the address for a question that is not saved yet. */
export const newQuestionId = "new";

/** The uploads of a question that is not saved yet have a name of their own, which the question keeps afterwards. */
let newUploads = 1;
const startedAs = new Map<string, number>();
const uploadsOf = (id: string) => {
  const started = id === newQuestionId ? newUploads : startedAs.get(id);
  return started === undefined ? id : `${newQuestionId} ${started}`;
};

/** P14b. One question of the tutor's bank. */
export function QuestionPage({ questionId }: { questionId: string }) {
  return (
    <NeedsPermission anyOf={["bankQuestion.edit"]}>
      {questionId === newQuestionId ? <NewQuestion /> : <QuestionLoader key={questionId} questionId={questionId} />}
    </NeedsPermission>
  );
}

function NewQuestion() {
  const t = useTranslations("bank");
  const locale = useLocale();
  const router = useRouter();
  const viewer = useWorkspaceViewer();
  const [empty] = useState(() => newQuestion(locale));
  return (
    <StaffFrame title={t("newTitle")} intro={t("newIntro")} backHref={destinationPath(locale, "tutor", "questionBank")}>
      <QuestionEditor
        question={null}
        savedForm={empty}
        onChanged={({ id }) => {
          startedAs.set(id, newUploads);
          newUploads += 1;
          // What was added while it was being saved.
          if (viewer) carryDraft(viewer.id, `question ${newQuestionId}`, `question ${id}`);
          router.replace(linkedPagePath(locale, "bankQuestion", { questionId: id }));
        }}
        reload={() => undefined}
      />
    </StaffFrame>
  );
}

function QuestionLoader({ questionId }: { questionId: string }) {
  const t = useTranslations("bank");
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn(questionPath(questionId), bankQuestionSchema);
  const savedForm = useMemo(() => data && questionFormOf(data.content), [data]);
  return (
    <StaffFrame
      title={data ? data.content.topic : t("title")}
      intro={data && <ItemState item={data} />}
      backHref={destinationPath(locale, "tutor", "questionBank")}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && savedForm && <QuestionEditor question={data} savedForm={savedForm} onChanged={set} reload={() => void reload()} />}
    </StaffFrame>
  );
}

type EditorProps = { question: BankQuestion | null; savedForm: QuestionForm; onChanged: (question: BankQuestion) => void; reload: () => void };

function QuestionEditor({ question, savedForm, onChanged, reload }: EditorProps) {
  const t = useTranslations();
  const id = question?.id ?? newQuestionId;
  const work = useDraft<QuestionForm>(`question ${id}`, question?.version ?? 0, savedForm);
  const checked = checkQuestion(work.form, t);
  // Stays here, because nobody has answered the new version yet and the part that repairs an answer goes away.
  const [corrected, setCorrected] = useState("");
  const missing = question ? missingIn(question.content) : [];
  return (
    <>
      {question?.isUsed && <p className={`${styles.box} ${styles.warning}`}>{t("bank.isUsed", { number: question.latest ?? 1 })}</p>}
      {question?.archived ? (
        <p>{t("publishing.cannotEdit")}</p>
      ) : (
        <DraftForm
          work={work}
          request={(content) =>
            question
              ? { method: "PUT", path: questionPath(question.id), body: { version: question.version, content } }
              : { method: "POST", path: "/bank-questions", body: { content }, isKeyed: true }
          }
          reply={bankQuestionSchema}
          check={(form) => checkQuestion(form, t)}
          refused={(fields) => refusedQuestion(fields, t, work.form)}
          onSaved={onChanged}
          onOutdated={reload}
        >
          <QuestionFields id={id} form={work.form} change={work.change} />
        </DraftForm>
      )}
      <section className={styles.section}>
        <h2>{t("bank.previewTitle")}</h2>
        {"content" in checked ? (
          <div className={styles.preview}>
            <QuestionPreview content={checked.content} />
          </div>
        ) : (
          <p className={styles.note}>{t("bank.previewLater")}</p>
        )}
      </section>
      {question && (
        <ItemActions
          item={question}
          path={`${questionPath(question.id)}/actions`}
          reply={bankQuestionSchema}
          isUnsaved={work.isChanged}
          intro={t("bank.finishIntro")}
          finished={(number) => t("bank.finished", { number })}
          missing={missing.length > 0 ? t("bank.missing", { fields: missing.map((name) => questionFieldName(t, name)).join("; ") }) : null}
          onChanged={onChanged}
          onOutdated={reload}
        />
      )}
      <Said>{corrected}</Said>
      {question?.isUsed && question.hasChanges && !question.archived && (
        <Correct
          question={question}
          isUnsaved={work.isChanged}
          onCorrected={(changed) => {
            setCorrected(t("bank.corrected"));
            onChanged(changed);
          }}
          reload={reload}
        />
      )}
    </>
  );
}

type FieldsProps = { id: string; form: QuestionForm; change: (part: Partial<QuestionForm>) => void };

function QuestionFields({ id, form, change }: FieldsProps) {
  const t = useTranslations();
  const canAddPictures = useLearningOptions()?.canUploadFiles ?? false;
  const { parts, languages } = form;
  const changePart = (index: number, part: Partial<PartForm>) => change({ parts: parts.map((other, place) => (place === index ? { ...other, ...part } : other)) });
  const shared = { languages, canAddPictures };
  const fieldsOf = (index: number) => <PartFields {...shared} index={index} part={parts[index]!} hasStem={parts.length > 1} change={(part) => changePart(index, part)} />;
  return (
    <>
      <div className={styles.pair}>
        <SubjectField value={form.subject} onChange={(subject) => change({ subject })} />
        <TextField name="topic" label={t("bank.field.topic")} help={t("bank.topicHelp")} maxLength={100} value={form.topic} onChange={(topic) => change({ topic })} />
        <Select
          name="difficulty"
          label={t("bank.field.difficulty")}
          placeholder={t("publishing.choose")}
          options={choicesOf(difficulties, (key) => t(`bank.difficulties.${key}`))}
          value={form.difficulty}
          onChange={(key) => change({ difficulty: key as QuestionForm["difficulty"] })}
        />
        <TextField
          name="paper"
          label={t("bank.field.paper")}
          optional={t("form.optional")}
          help={t("bank.paperHelp")}
          maxLength={100}
          value={form.paper}
          onChange={(paper) => change({ paper })}
        />
        <Select
          name="rights.kind"
          label={t("bank.field.rights")}
          help={t("bank.rightsHelp")}
          placeholder={t("publishing.choose")}
          options={choicesOf(rightsKinds, (key) => t(`bank.rightsKinds.${key}`))}
          value={form.rights.kind || null}
          onChange={(key) => change({ rights: { ...form.rights, kind: key as (typeof rightsKinds)[number] } })}
        />
        <TextField
          name="rights.note"
          label={t("bank.field.note")}
          {...(form.rights.kind === "ownWork" && { optional: t("form.optional") })}
          help={t("bank.noteHelp")}
          maxLength={300}
          value={form.rights.note}
          onChange={(note) => change({ rights: { ...form.rights, note } })}
        />
      </div>
      <CheckboxGroup
        name="languages"
        label={t("bank.field.languages")}
        help={t("bank.languagesHelp")}
        options={choicesOf(["en", "zh-HK"] as const, (key) => t(`publishing.language.${key}`))}
        value={languages}
        onChange={(keys) => change({ languages: (["en", "zh-HK"] as Locale[]).filter((key) => keys.includes(key)) })}
      />
      <p className={styles.note}>{t("bank.formulaHelp")}</p>
      <BothBlocksField
        {...shared}
        uploadId={`question ${uploadsOf(id)} stem`}
        name="stem"
        label={t(parts.length > 1 ? "bank.sharedText" : "bank.field.stem")}
        isOptional={parts.length > 1}
        value={form.stem}
        onChange={(stem) => change({ stem })}
      />
      {parts.length === 1 ? (
        fieldsOf(0)
      ) : (
        <OrderedList
          label={t("bank.field.parts")}
          items={parts.map((part, index) => ({ key: part.id, name: t("paper.part", { letter: partLetter(index) }), content: fieldsOf(index) }))}
          onMove={(from, to) => change({ parts: moved(parts, from, to) })}
          onRemove={(index) => change({ parts: parts.filter((_, place) => place !== index) })}
        />
      )}
      {parts.length < 10 && (
        <div>
          <Button variant="outline" onPress={() => change({ parts: [...parts, newPart(parts.at(-1)?.kind)] })}>
            {t("bank.addPart")}
          </Button>
        </div>
      )}
    </>
  );
}

type PartFieldsProps = {
  index: number;
  part: PartForm;
  /** The question itself is asked in each part. */
  hasStem: boolean;
  languages: readonly Locale[];
  canAddPictures: boolean;
  change: (part: Partial<PartForm>) => void;
};

const partKinds = ["choice", "number", "written"] as const;

function PartFields({ index, part, hasStem, change, ...shared }: PartFieldsProps) {
  const t = useTranslations();
  const place = `parts.${index}`;
  const { options, correctIds } = part;
  // With one part, the text above asks the question. An old one can have a text here as well.
  const showsPrompt = hasStem || part.prompt.en.length > 0 || part.prompt["zh-HK"].length > 0;
  return (
    <div className={styles.stack}>
      {hasStem && <strong>{t("paper.part", { letter: partLetter(index) })}</strong>}
      <div className={styles.pair}>
        <Select
          name={`${place}.kind`}
          label={t("bank.field.kind")}
          placeholder={t("publishing.choose")}
          options={choicesOf(partKinds, (key) => t(`bank.kinds.${key}`))}
          value={part.kind}
          onChange={(key) => {
            const kind = key as PartForm["kind"];
            change({ kind, ...(kind === "choice" && options.length === 0 && { options: [newOption(), newOption(), newOption(), newOption()] }) });
          }}
        />
        <TextField name={`${place}.marks`} label={t("bank.field.marks")} inputMode="numeric" autoComplete="off" value={part.marks} onChange={(marks) => change({ marks })} />
      </div>
      {showsPrompt && (
        <BothBlocksField {...shared} uploadId={`part ${part.id} prompt`} name={`${place}.prompt`} label={t("bank.field.prompt")} value={part.prompt} onChange={(prompt) => change({ prompt })} />
      )}
      {part.kind === "choice" && (
        <>
          <OrderedList
            label={t("bank.field.options")}
            items={options.map((option, number) => ({
              key: option.id,
              name: t("bank.option", { number: number + 1 }),
              content: (
                <>
                  <BothBlocksField
                    {...shared}
                    uploadId={`option ${option.id}`}
                    name={`${place}.options.${number}.content`}
                    label={`${t("bank.option", { number: number + 1 })} (${optionLetter(number)})`}
                    rows={1}
                    value={option.content}
                    onChange={(content) => change({ options: options.map((other) => (other.id === option.id ? { ...other, content } : other)) })}
                  />
                  <Checkbox
                    name={number === 0 ? `${place}.correctIds` : `${place}.correctIds.${number}`}
                    label={t("bank.isRight", { letter: optionLetter(number) })}
                    isSelected={correctIds.includes(option.id)}
                    onChange={(isRight) =>
                      // In the order of the options, so that ticking one twice changes nothing.
                      change({ correctIds: options.map(({ id }) => id).filter((id) => (id === option.id ? isRight : correctIds.includes(id))) })
                    }
                  />
                </>
              ),
            }))}
            onMove={(from, to) => change({ options: moved(options, from, to) })}
            {...(options.length > 2 && {
              onRemove: (number: number) =>
                change({ options: options.filter((_, other) => other !== number), correctIds: correctIds.filter((id) => id !== options[number]!.id) }),
            })}
          />
          <p className={styles.note}>{t("bank.rightHelp")}</p>
          {options.length < 8 && (
            <div>
              <Button onPress={() => change({ options: [...options, newOption()] })}>{t("bank.addOption")}</Button>
            </div>
          )}
        </>
      )}
      {part.kind === "number" && (
        <div className={styles.pair}>
          <TextField name={`${place}.answer`} label={t("bank.field.answer")} help={t("bank.answerHelp")} autoComplete="off" maxLength={40} value={part.answer} onChange={(answer) => change({ answer })} />
          <TextField name={`${place}.tolerance`} label={t("bank.field.tolerance")} help={t("bank.toleranceHelp")} autoComplete="off" maxLength={40} value={part.tolerance} onChange={(tolerance) => change({ tolerance })} />
          <TextField name={`${place}.unit`} label={t("bank.field.unit")} optional={t("form.optional")} help={t("bank.unitHelp")} maxLength={30} value={part.unit} onChange={(unit) => change({ unit })} />
        </div>
      )}
      {part.kind === "written" && (
        <>
          <BothBlocksField {...shared} uploadId={`part ${part.id} guide`} name={`${place}.guide`} label={t("bank.field.guide")} help={t("bank.guideHelp")} value={part.guide} onChange={(guide) => change({ guide })} />
          <Checkbox name={`${place}.canAttach`} label={t("bank.canAttach")} isSelected={part.canAttach} onChange={(canAttach) => change({ canAttach })} />
        </>
      )}
      <BothBlocksField
        {...shared}
        uploadId={`part ${part.id} explanation`}
        name={`${place}.explanation`}
        label={t("bank.field.explanation")}
        help={t("bank.explanationHelp")}
        isOptional
        value={part.explanation}
        onChange={(explanation) => change({ explanation })}
      />
    </div>
  );
}

type CorrectProps = { question: BankQuestion; isUnsaved: boolean; onCorrected: (question: BankQuestion) => void; reload: () => void };

/** Repairs a wrong answer key, and has every submitted attempt marked again. */
function Correct({ question: { id, version, latest }, isUnsaved, onCorrected, reload }: CorrectProps) {
  const t = useTranslations();
  const { values, change, reset } = useFormDraft(`correct ${id}`, { reason: "" });
  const request = useRequest();
  const [error, setError] = useState("");
  const correct = async () => {
    const reason = values.reason.trim();
    setError(reason ? "" : t("form.required"));
    if (!reason) return;
    const result = await request.send({ method: "POST", path: `${questionPath(id)}/actions`, body: { action: "correct", version, reason }, reply: bankQuestionSchema, isKeyed: true });
    if (result?.ok) {
      reset();
      onCorrected(result.data);
    } else if (result?.failure.code === "CONFLICT") reload();
  };
  const { failure } = request;
  const isMore = failure?.code === "ACTION_FORBIDDEN" || failure?.code === "VALIDATION_FAILED";
  return (
    <section className={styles.section}>
      <h2>{t("bank.correctTitle")}</h2>
      {needsConfirming(failure) ? (
        <ConfirmIdentity request={request} onConfirmed={() => void correct()} />
      ) : (
        <>
          <p>{t("bank.correctIntro", { number: latest ?? 1 })}</p>
          {isUnsaved && <p className={styles.note}>{t("publishing.saveFirst")}</p>}
          <TextField
            label={t("bank.reason")}
            help={t("bank.reasonHelp")}
            rows={2}
            maxLength={1000}
            isInvalid={error !== ""}
            value={values.reason}
            onChange={(reason) => change({ reason })}
          />
          {error && <p role="alert">{error}</p>}
          {isMore ? (
            <p role="alert" className={`${styles.box} ${styles.warning}`}>
              {t("bank.correctRefused")}
            </p>
          ) : (
            <FormProblem failure={failure} waitSeconds={request.waitSeconds} />
          )}
          <div>
            <Button variant="outline" isBusy={request.isPending} isDisabled={isUnsaved || request.waitSeconds > 0} onPress={() => void correct()}>
              {t("bank.correct")}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
