"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { mistakeReasons, mistakeSchema, mistakesResponseSchema, type Mistake, type RevisionTask } from "../../contracts/assessment";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { AskAi } from "../assistant/ask-ai";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useDraft } from "../publishing/use-draft";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { cardFromMistake } from "./card-text";
import { KeptForm, useKeptSave } from "./kept-form";
import { MakeCard } from "./make-card";
import { PartWithAnswer } from "./part-with-answer";
import { QuestionText } from "./question-text";
import { PlanRevision, RevisionTasks } from "./revision-tasks";
import { useStart } from "./start-test";
import { useChanges } from "./use-notes";
import { useStudentSubjects } from "./use-student-subjects";
import { cleanWords } from "./words";

const any = "any";
const mostAtOnce = 50;

/** P23. What went wrong, until the student has resolved it, and what they plan to revise. */
export function MistakesPage() {
  return useWorkspaceViewer() ? <Mistakes /> : null;
}

function Mistakes() {
  const t = useTranslations("mistakes");
  const subjects = useStudentSubjects();
  const { values, change } = useFormDraft("mistakes", { resolved: "false", reason: any, subject: any });
  const reason = mistakeReasons.find((name) => name === values.reason);
  const subject = subjects.find(({ id }) => id === values.subject)?.id;
  const changes = useChanges<Mistake>();
  const revision = useChanges<RevisionTask>();
  const locale = useLocale();
  const isResolved = values.resolved === "true";
  const path = withQuery("/mistakes", { locale, resolved: String(isResolved), ...(reason && { reason }), ...(subject && { subject }) });
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      <div className={commerce.filters}>
        <Select
          label={t("show")}
          placeholder={t("show")}
          options={["false", "true"].map((id) => ({ id, label: t(id === "true" ? "resolvedOnes" : "openOnes") }))}
          value={String(isResolved)}
          onChange={(key) => change({ resolved: String(key) })}
        />
        <Select
          label={t("reason")}
          placeholder={t("anyReason")}
          options={[{ id: any, label: t("anyReason") }, ...mistakeReasons.map((id) => ({ id, label: t(`reasons.${id}`) }))]}
          value={reason ?? any}
          onChange={(key) => change({ reason: String(key) })}
        />
        {subjects.length > 1 && (
          <Select label={t("subject")} placeholder={t("anySubject")} options={[{ id: any, label: t("anySubject") }, ...subjects]} value={subject ?? any} onChange={(key) => change({ subject: String(key) })} />
        )}
      </div>
      <MistakeList
        key={path}
        path={path}
        changes={changes}
        belongs={(mistake) => mistake.isResolved === isResolved && (!reason || mistake.reason === reason) && (!subject || mistake.subject === subject)}
        empty={
          isResolved || reason || subject ? (
            <StateMessage kind="empty" title={t("noneFound")} />
          ) : (
            <StateMessage kind="empty" title={t("none")} message={t("noneHelp")} actions={<Link href={destinationPath(locale, "student", "practice")}>{t("toPractice")}</Link>} />
          )
        }
        onPlanned={revision.put}
      />
      <RevisionTasks changes={revision} />
    </PageFrame>
  );
}

type MistakeListProps = {
  path: `/${string}`;
  changes: ReturnType<typeof useChanges<Mistake>>;
  belongs: (mistake: Mistake) => boolean;
  empty: React.ReactNode;
  onPlanned: (task: RevisionTask) => void;
};

function MistakeList({ path, changes, belongs, empty, onPlanned }: MistakeListProps) {
  const t = useTranslations("mistakes");
  const pages = useOwnPages(path, mistakesResponseSchema);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [said, setSaid] = useState("");
  const { start, isPending, failure, waitSeconds } = useStart();
  const items = changes.in(pages.items).filter(belongs);
  const wanted = items.map(({ id }) => id).filter((id) => chosen.length === 0 || chosen.includes(id)).slice(0, mostAtOnce);
  return (
    <Section title={t("list")}>
      <Said>{said}</Said>
      {wanted.length > 0 && (
        <div className={commerce.stack}>
          <FormProblem failure={failure} waitSeconds={waitSeconds} />
          <div>
            <Button variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void start({ from: "mistakes", mistakeIds: wanted })}>
              {t(chosen.length > 0 ? "tryChosen" : "tryAll", { count: wanted.length })}
            </Button>
          </div>
        </div>
      )}
      <ListOfPages pages={{ ...pages, items }} label={t("list")} empty={empty}>
        {(mistake) => (
          <MistakeCard
            key={mistake.id}
            mistake={mistake}
            isChosen={chosen.includes(mistake.id)}
            onChoose={(isChosen) => setChosen(isChosen ? [...chosen, mistake.id] : chosen.filter((id) => id !== mistake.id))}
            onChanged={(changed) => {
              if (changed.isResolved !== mistake.isResolved) setSaid(t(changed.isResolved ? "nowResolved" : "nowOpen"));
              setChosen(chosen.filter((id) => id !== changed.id || belongs(changed)));
              changes.put(changed);
            }}
            onPlanned={onPlanned}
          />
        )}
      </ListOfPages>
    </Section>
  );
}

type MistakeCardProps = {
  mistake: Mistake;
  isChosen: boolean;
  onChoose: (isChosen: boolean) => void;
  onChanged: (mistake: Mistake) => void;
  onPlanned: (task: RevisionTask) => void;
};

function MistakeCard({ mistake, isChosen, onChoose, onChanged, onPlanned }: MistakeCardProps) {
  const t = useTranslations("mistakes");
  const locale = useLocale();
  const { id, topic, question, reason, note, isResolved, tries, timesWrong } = mistake;
  const [isEditing, setIsEditing] = useState(false);
  const request = useKeptSave({ ...savedAs(locale), existing: mistake, onSaved: onChanged, onRead: onChanged });
  const [last] = tries;
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <strong className={commerce.name}>{topic}</strong>
        {reason && <StateBadge>{t(`reasons.${reason}`)}</StateBadge>}
      </div>
      <QuestionText blocks={question.stem} lang={question.language} />
      <QuestionText blocks={question.part.part.prompt} lang={question.language} />
      <details className={commerce.fold}>
        <summary>{t("showAnswer")}</summary>
        <div className={commerce.stack}>
          <PartWithAnswer found={question.part} lang={question.language} hasPrompt={false} />
        </div>
      </details>
      <p className={commerce.note}>
        {t("timesWrong", { count: timesWrong })}
        {last && ` · ${t(last.isRight ? "lastRight" : "lastWrong", { date: shownDay(locale, last.at) })}`}
      </p>
      {last && <Link href={linkedPagePath(locale, "examResults", { attemptId: last.attemptId })}>{t("openTry")}</Link>}
      {isEditing ? (
        <ReasonForm mistake={mistake} onChanged={onChanged} onClose={() => setIsEditing(false)} />
      ) : (
        note && <p className={commerce.words}>{note}</p>
      )}
      <Checkbox label={t("choose")} isSelected={isChosen} onChange={onChoose} />
      {request.isGone ? <p role="alert">{t("gone")}</p> : <FormProblem failure={request.failure} waitSeconds={request.waitSeconds} />}
      <div className={commerce.row}>
        <Button variant="outline" isBusy={request.isPending} isDisabled={request.waitSeconds > 0} onPress={() => void request.save(null, { reason, note, isResolved: !isResolved })}>
          {t(isResolved ? "openAgain" : "resolve")}
        </Button>
        {!isEditing && (
          <Button variant="outline" onPress={() => setIsEditing(true)}>
            {t(reason || note ? "changeWhy" : "why")}
          </Button>
        )}
      </div>
      <PlanRevision from={`mistake ${id}`} start={{ title: topic, about: { kind: "mistake", mistakeId: id } }} onSaved={onPlanned} />
      <AskAi place={{ kind: "mistake", mistakeId: id }} />
      <MakeCard from={`mistake ${id}`} start={{ ...cardFromMistake(mistake), subject: mistake.subject, topic, noteId: null }} />
    </li>
  );
}

const savedAs = (locale: string) => ({
  path: "/mistakes" as const,
  query: { locale },
  reply: mistakeSchema,
  lists: { paths: [withQuery("/mistakes", { locale, resolved: "false" }), withQuery("/mistakes", { locale, resolved: "true" })], reply: mistakesResponseSchema },
});

/** Why it went wrong, in the student's own words. */
function ReasonForm({ mistake, onChanged, onClose }: { mistake: Mistake; onChanged: (mistake: Mistake) => void; onClose: () => void }) {
  const t = useTranslations("mistakes");
  const all = useTranslations();
  const locale = useLocale();
  const work = useDraft(`mistake ${mistake.id}`, mistake.version, { reason: mistake.reason, note: mistake.note ?? "" });
  const { form, change } = work;
  const request = useKeptSave({
    ...savedAs(locale),
    existing: mistake,
    onRead: onChanged,
    onSaved(saved) {
      work.drop();
      onChanged(saved);
      onClose();
    },
  });
  return (
    <KeptForm
      work={work}
      request={request}
      errors={{}}
      canReturn={false}
      label={t("save")}
      onSave={() => void request.save(null, { reason: form.reason, note: cleanWords(form.note) || null, isResolved: mistake.isResolved })}
      onClose={onClose}
      other={
        <p className={commerce.words}>
          {mistake.reason ? t(`reasons.${mistake.reason}`) : t("noReason")}
          {mistake.note && `\n${mistake.note}`}
        </p>
      }
    >
      <Select
        label={t("whyLabel")}
        placeholder={t("noReason")}
        options={[{ id: any, label: t("noReason") }, ...mistakeReasons.map((id) => ({ id, label: t(`reasons.${id}`) }))]}
        value={form.reason ?? any}
        onChange={(key) => change({ reason: mistakeReasons.find((name) => name === key) ?? null })}
      />
      <TextField name="note" rows={3} maxLength={2000} label={t("note")} optional={all("form.optional")} value={form.note} onChange={(note) => change({ note })} />
    </KeptForm>
  );
}
