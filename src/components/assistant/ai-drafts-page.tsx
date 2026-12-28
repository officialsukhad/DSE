"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState } from "react";
import { aiDraftSchema, aiDraftsResponseSchema, askDraftRequestSchema, draftKinds, keepDraftRequestSchema, type AiDraft } from "../../contracts/assistant";
import { managedDocumentsResponseSchema } from "../../contracts/materials";
import { managedCourseSchema } from "../../contracts/publishing";
import { linkedPagePath } from "../../contracts/routes";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { OwnCourse } from "../learning/own-course";
import { QuestionWithAnswers } from "../learning/question-view";
import { cleanWords } from "../learning/words";
import { Action } from "../operations/action";
import { errorsOfInput, errorsOfReply, wholeNumber } from "../operations/errors";
import { managedCoursePath } from "../publishing/course-editor";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import { StateMessage } from "../states/state-message";
import { AiNotice, mayAsk } from "./ai-notice";
import { aiTimeoutSeconds, assistantResource, useAssistant } from "./assistant";
import { Citations } from "./citations";

/** Feedback on a student's work belongs to staff help, which is off. */
const offeredKinds = draftKinds.filter((kind) => kind !== "feedback");
const lookAgainSeconds = 3;
const draftPath = (id: string): `/${string}` => `/ai-drafts/${encodeURIComponent(id)}`;

/** P25b. Drafts for teaching, from the tutor's own lessons and notes. Nothing here reaches a student by itself. */
export function AiDraftsPage() {
  const t = useTranslations("aiDrafts");
  const { data, failure } = useAssistant();
  useEffect(() => {
    void assistantResource.load();
  }, []);
  return (
    <NeedsPermission anyOf={["aiDraft.create"]}>
      <PageFrame title={t("title")} intro={t("intro")} isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void assistantResource.load()}>
        {data?.drafts.state === "off" && <StateMessage kind="unavailable" title={t("off")} message={t("offHelp")} />}
        {data && data.drafts.state !== "off" && (
          <>
            <AiNotice options={data} use="drafts" />
            <OwnCourse>{(courseId) => <Drafts key={courseId} courseId={courseId} mayAsk={mayAsk(data, "drafts")} />}</OwnCourse>
          </>
        )}
      </PageFrame>
    </NeedsPermission>
  );
}

function Drafts({ courseId, mayAsk }: { courseId: string; mayAsk: boolean }) {
  const t = useTranslations("aiDrafts");
  const locale = useLocale();
  const pages = useOwnPages<AiDraft>(withQuery("/ai-drafts", { courseId }), aiDraftsResponseSchema);
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  return (
    <>
      <Section title={t("new")}>
        <AskForm
          courseId={courseId}
          mayAsk={mayAsk}
          onAsked={(draft) => {
            setSaid("");
            setOpen(draft.id);
            void pages.reload();
            void assistantResource.load();
          }}
        />
      </Section>
      <Section title={t("earlier")}>
        <Said>{said}</Said>
        <ListOfPages pages={pages} label={t("earlier")} empty={t("none")}>
          {({ id, kind, createdAt }) => {
            const name = `${t(`kinds.${kind}`)}, ${shownMoment(locale, createdAt)}`;
            return (
              <li key={id} className={commerce.item}>
                <p className={commerce.row}>
                  <strong>{name}</strong>
                  <Button variant="outline" aria-expanded={open === id} aria-label={`${t(open === id ? "close" : "open")}: ${name}`} onPress={() => setOpen(open === id ? null : id)}>
                    {t(open === id ? "close" : "open")}
                  </Button>
                </p>
                {open === id && (
                  <OneDraft
                    id={id}
                    name={name}
                    onGone={() => {
                      setOpen(null);
                      setSaid(t("deleted"));
                      void pages.reload();
                    }}
                  />
                )}
              </li>
            );
          }}
        </ListOfPages>
      </Section>
    </>
  );
}

type AskFormProps = { courseId: string; mayAsk: boolean; onAsked: (draft: AiDraft) => void };

function AskForm({ courseId, mayAsk, onAsked }: AskFormProps) {
  const t = useTranslations("aiDrafts");
  const all = useTranslations();
  const locale = useLocale();
  const { data: course } = useOwn(managedCoursePath(courseId), managedCourseSchema);
  const { items: documents } = useAll(withQuery("/managed-documents", { courseId }), managedDocumentsResponseSchema);
  const [firstId] = useState(() => crypto.randomUUID());
  const { values, change, reset } = useFormDraft(`ai draft ${courseId}`, { id: "", kind: "questions", lessonIds: [] as string[], documentIds: [] as string[], instructions: "", count: "5" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const lessons = (course?.content.modules ?? []).flatMap((module) => module.lessons.map(({ id, title }) => ({ id, label: shownIn(locale, { en: title.en ?? "", "zh-HK": title["zh-HK"] ?? "" }) || t("noTitle") })));
  const notes = (documents ?? []).filter(({ latest }) => latest !== null).map(({ id, title }) => ({ id, label: shownIn(locale, title) }));
  const isQuestions = values.kind === "questions";

  const ask = async () => {
    // The same identifier until an answer comes, so that asking again after a lost reply makes no second draft.
    const body = { id: values.id || firstId, courseId, kind: values.kind, lessonIds: values.lessonIds, documentIds: values.documentIds, instructions: cleanWords(values.instructions), count: isQuestions ? wholeNumber(values.count) : null };
    const parsed = askDraftRequestSchema.safeParse(body);
    const wrong = parsed.success ? {} : errorsOfInput(all, parsed.error, body);
    if (isQuestions && body.count === null) wrong.count = all("form.required");
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const result = await request.send({ method: "POST", path: "/ai-drafts", body, reply: aiDraftSchema, isKeyed: true, timeoutSeconds: aiTimeoutSeconds });
    if (result?.ok) {
      reset();
      change({ id: crypto.randomUUID() });
      return onAsked(result.data);
    }
    if (result?.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    if (result) void assistantResource.load();
  };
  return (
    <SaveForm request={request} errors={errors} saveLabel={t("make")} onSave={() => mayAsk && void ask()}>
      <Select label={t("kind")} placeholder={t("kind")} options={offeredKinds.map((id) => ({ id, label: t(`kinds.${id}`) }))} value={values.kind} onChange={(id) => change({ kind: String(id) })} />
      {lessons.length > 0 && <CheckboxGroup label={t("lessons")} help={t("sourcesHelp")} options={lessons} value={values.lessonIds} onChange={(lessonIds) => change({ lessonIds: lessonIds.slice(0, 10) })} />}
      {notes.length > 0 && <CheckboxGroup label={t("documents")} options={notes} value={values.documentIds} onChange={(documentIds) => change({ documentIds: documentIds.slice(0, 10) })} />}
      <TextField name="instructions" label={t("instructions")} help={t(`instructionsHelp.${values.kind as (typeof offeredKinds)[number]}`)} rows={4} maxLength={4000} value={values.instructions} onChange={(instructions) => change({ instructions })} />
      {isQuestions && <TextField name="count" label={t("count")} help={t("countHelp")} inputMode="numeric" value={values.count} onChange={(count) => change({ count })} />}
      {!mayAsk && <p>{t("notNow")}</p>}
    </SaveForm>
  );
}

function OneDraft({ id, name, onGone }: { id: string; name: string; onGone: () => void }) {
  const t = useTranslations("aiDrafts");
  const all = useTranslations();
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn(draftPath(id), aiDraftSchema);
  const [picked, setPicked] = useState<readonly number[]>([]);
  const [said, setSaid] = useState("");
  const isWorking = data?.state === "working";
  useEffect(() => {
    if (!isWorking) return;
    const again = setInterval(() => void reload(), lookAgainSeconds * 1000);
    return () => clearInterval(again);
  }, [isWorking, reload]);
  if (!data) return <p role="status">{t(failure ? "notLoaded" : "loading")}</p>;
  const { state, questions, text, sources, keptQuestionIds } = data;
  return (
    <div className={commerce.stack}>
      {state === "working" && <p role="status">{t("working")}</p>}
      {state === "failed" && <p role="status">{t("failed")}</p>}
      {state === "ready" && (
        <>
          <p>
            <StateBadge look="wait">{t("isDraft")}</StateBadge> {all("ai.isAi")}.
          </p>
          {text !== null && (
            <>
              <p className={commerce.words}>{text}</p>
              <div>
                <Button
                  variant="outline"
                  onPress={() =>
                    void navigator.clipboard
                      .writeText(text)
                      .then(() => setSaid(t("copied")))
                      .catch(() => setSaid(t("notCopied")))
                  }
                >
                  {t("copy")}
                </Button>
              </div>
            </>
          )}
          {questions?.map((question, index) => (
            <section key={index} aria-label={t("question", { number: index + 1 })} className={commerce.box}>
              <h3>{t("question", { number: index + 1 })}</h3>
              <QuestionWithAnswers content={question} />
              <Checkbox label={t("pick", { number: index + 1 })} isSelected={picked.includes(index)} onChange={(isOn) => setPicked(isOn ? [...picked, index].sort((a, b) => a - b) : picked.filter((one) => one !== index))} />
            </section>
          ))}
          <Said>{said}</Said>
          {questions && (
            <Action
              id={`keep ${id}`}
              label={t("keep")}
              variant="primary"
              isDisabled={picked.length === 0}
              intro={t("keepHelp", { count: picked.length })}
              schema={keepDraftRequestSchema}
              reply={aiDraftSchema}
              call={() => ({ path: `${draftPath(id)}/keep`, body: { questions: picked } })}
              onDone={(kept) => {
                set(kept);
                setSaid(t("kept", { count: picked.length }));
                setPicked([]);
              }}
              onOutdated={() => void reload()}
            />
          )}
          {keptQuestionIds.length > 0 && (
            <div>
              <strong>{t("inBank")}</strong>
              <ul className={commerce.plain}>
                {keptQuestionIds.map((questionId, index) => (
                  <li key={questionId}>
                    <Link href={linkedPagePath(locale, "bankQuestion", { questionId })}>{t("openKept", { number: index + 1 })}</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Citations sources={sources} />
        </>
      )}
      {state !== "working" && <Action id={`delete draft ${id}`} label={t("delete")} named={name} intro={t("deleteHelp")} call={() => ({ method: "DELETE", path: draftPath(id) })} onDone={onGone} />}
    </div>
  );
}
