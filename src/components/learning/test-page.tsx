"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  bankQuestionSchema,
  bankQuestionsResponseSchema,
  managedTestSchema,
  markedBy,
  testContentSchema,
  testKinds,
  type BankQuestionSummary,
  type ManagedTest,
  type TestContent,
} from "../../contracts/assessment";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import { ListOfPages } from "../commerce/parts";
import { useOwnPages } from "../account/use-own-pages";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { DraftForm } from "../publishing/draft-form";
import { BothField, choicesOf } from "../publishing/fields";
import { shownIn, type Both } from "../publishing/form-values";
import { moved, OrderedList } from "../publishing/ordered-list";
import type { Problem } from "../publishing/problems";
import styles from "../publishing/publishing.module.css";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import { useDraft } from "../publishing/use-draft";
import { ItemActions, ItemState, useLearningOptions } from "./course-items";
import { Excerpt, FilterForm, filterQuery, noFilters, QuestionFacts } from "./question-bank-page";
import { newQuestionId } from "./question-page";
import { QuestionPreview } from "./question-view";
import { titleProblems } from "./title-problems";
import { cleanWords } from "./words";

const testPath = (id: string): `/${string}` => `/managed-tests/${encodeURIComponent(id)}`;
const maximumQuestions = 150;

/** P15b. One test of a course: its rules and its questions. */
export function TestPage({ testId }: { testId: string }) {
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <TestLoader key={testId} testId={testId} />
    </NeedsPermission>
  );
}

function TestLoader({ testId }: { testId: string }) {
  const t = useTranslations("tests");
  const locale = useLocale();
  const { data, failure, reload, set } = useOwn(testPath(testId), managedTestSchema);
  return (
    <StaffFrame
      title={data ? shownIn(locale, data.title) : t("title")}
      intro={data && <ItemState item={data} />}
      backHref={destinationPath(locale, "tutor", "mockTests")}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && <TestEditor test={data} onChanged={set} reload={() => void reload()} />}
    </StaffFrame>
  );
}

type TestForm = Omit<TestContent, "instructions" | "minutes" | "attempts"> & { instructions: Both; minutes: string; attempts: string };

const formOf = (content: TestContent): TestForm => ({
  ...content,
  instructions: { en: content.instructions.en ?? "", "zh-HK": content.instructions["zh-HK"] ?? "" },
  minutes: content.minutes === null ? "" : String(content.minutes),
  attempts: content.attempts === null ? "" : String(content.attempts),
});
const wholeNumber = (text: string) => (text.trim() === "" ? null : /^\s*\d{1,4}\s*$/.test(text) ? Number(text) : NaN);
const contentOf = (form: TestForm) => ({
  ...form,
  instructions: { en: cleanWords(form.instructions.en) || null, "zh-HK": cleanWords(form.instructions["zh-HK"]) || null },
  // Practice has no time limit. What was typed stays in the field, in case the kind changes back.
  minutes: form.kind === "mock" ? wholeNumber(form.minutes) : null,
  attempts: wholeNumber(form.attempts),
});

type EditorProps = { test: ManagedTest; onChanged: (test: ManagedTest) => void; reload: () => void };

function TestEditor({ test, onChanged, reload }: EditorProps) {
  const t = useTranslations();
  const { id, version, content, archived, marks } = test;
  const savedForm = useMemo(() => formOf(content), [content]);
  const work = useDraft<TestForm>(`test ${id}`, version, savedForm);
  const { form, change } = work;
  const canBeMarkedByStaff = useLearningOptions()?.staffHelp ?? false;

  const labelOf = (field: string) => {
    const key = `tests.field.${field}` as "tests.field.minutes";
    return t.has(key) ? t(key) : field;
  };
  const check = (typed: TestForm): { content: TestContent } | { problems: Problem[] } => {
    const problems = titleProblems(t, typed.title);
    const checked = testContentSchema.safeParse(contentOf(typed));
    if (checked.success && problems.length === 0) return { content: checked.data };
    const limits: Record<string, { min: number; max: number }> = { minutes: { min: 5, max: 300 }, attempts: { min: 1, max: 10 } };
    for (const issue of checked.error?.issues ?? []) {
      const [field = "", language] = issue.path.map(String);
      if (field === "title" || problems.some(({ name }) => name.startsWith(field))) continue;
      const range = limits[field];
      const message = range ? t("form.outOfRange", range) : field === "instructions" ? t("form.tooLong", { max: 3000 }) : t("form.invalidFormat");
      problems.push({ name: field === "instructions" ? `${field}.${language}` : field, label: labelOf(field), message });
    }
    return { problems };
  };
  return (
    <>
      {archived ? (
        <p>{t("publishing.cannotEdit")}</p>
      ) : (
        <DraftForm
          work={work}
          request={(next) => ({ method: "PUT", path: testPath(id), body: { version, content: next } })}
          reply={managedTestSchema}
          check={check}
          refused={(fields) =>
            fields.map(({ path }) => {
              const [field = ""] = path.replace(/^content\./, "").split(".");
              return { name: field, label: labelOf(field), message: t(field === "questions" ? "tests.questionsRefused" : "form.invalidFormat") };
            })
          }
          onSaved={onChanged}
          onOutdated={reload}
        >
          <BothField name="title" label={t("courseEditor.field.title")} value={form.title} onChange={(title) => change({ title })} />
          <div className={styles.pair}>
            <Select
              name="kind"
              label={t("tests.kind")}
              help={t("tests.kindHelp")}
              placeholder={t("publishing.choose")}
              options={choicesOf(testKinds, (key) => t(`tests.kinds.${key}`))}
              value={form.kind}
              onChange={(key) => change({ kind: key as TestForm["kind"] })}
            />
            {form.kind === "mock" && (
              <TextField
                name="minutes"
                label={t("tests.field.minutes")}
                optional={t("form.optional")}
                help={t("tests.minutesHelp")}
                inputMode="numeric"
                autoComplete="off"
                value={form.minutes}
                onChange={(minutes) => change({ minutes })}
              />
            )}
            <TextField
              name="attempts"
              label={t("tests.field.attempts")}
              optional={t("form.optional")}
              help={t("tests.attemptsHelp")}
              inputMode="numeric"
              autoComplete="off"
              value={form.attempts}
              onChange={(attempts) => change({ attempts })}
            />
            {/* While nobody on the staff marks, there is nothing to choose. */}
            {(canBeMarkedByStaff || form.writtenMarkedBy === "staff") && (
              <Select
                name="writtenMarkedBy"
                label={t("tests.field.writtenMarkedBy")}
                placeholder={t("publishing.choose")}
                options={choicesOf(
                  markedBy.filter((key) => key === "self" || canBeMarkedByStaff),
                  (key) => t(`tests.markedBy.${key}`),
                )}
                value={form.writtenMarkedBy}
                onChange={(key) => change({ writtenMarkedBy: key as TestForm["writtenMarkedBy"] })}
              />
            )}
          </div>
          <BothField
            name="instructions"
            label={t("tests.field.instructions")}
            help={t("tests.instructionsHelp")}
            rows={3}
            value={form.instructions}
            onChange={(instructions) => change({ instructions })}
          />
          <Checkbox name="shuffle" label={t("tests.shuffle")} isSelected={form.shuffle} onChange={(shuffle) => change({ shuffle })} />
          {!canBeMarkedByStaff && <p className={styles.note}>{t("tests.selfMarked")}</p>}
          <Questions chosen={form.questions} onChange={(questions) => change({ questions })} />
        </DraftForm>
      )}
      <ItemActions
        item={test}
        path={`${testPath(id)}/actions`}
        reply={managedTestSchema}
        isUnsaved={work.isChanged}
        intro={t("tests.finishIntro", { count: content.questions.length, marks })}
        missing={content.questions.length === 0 ? t("tests.needsQuestion") : null}
        onChanged={onChanged}
        onOutdated={reload}
      />
    </>
  );
}

type Chosen = TestContent["questions"];

function Questions({ chosen, onChange }: { chosen: Chosen; onChange: (chosen: Chosen) => void }) {
  const t = useTranslations("tests");
  const [isAdding, setIsAdding] = useState(false);
  const { items, hasFailed, reload } = useAll("/bank-questions", bankQuestionsResponseSchema);
  const known = new Map(items?.map((question) => [question.id, question]));
  const change = (id: string, number: number) => onChange(chosen.map((other) => (other.id === id ? { id, number } : other)));
  return (
    <section aria-label={t("field.questions")} className={styles.section}>
      <h2>{t("field.questions")}</h2>
      {chosen.length === 0 && <p>{t("noQuestions")}</p>}
      {hasFailed && (
        <div className={styles.row}>
          <span>{t("bankFailed")}</span>
          <Button variant="outline" onPress={reload}>
            {t("again")}
          </Button>
        </div>
      )}
      {chosen.length > 0 && (
        <OrderedList
          label={t("field.questions")}
          items={chosen.map(({ id, number }, index) => ({
            key: id,
            name: t("question", { number: index + 1 }),
            content: <ChosenQuestion place={index + 1} id={id} number={number} found={known.get(id)} isLoaded={items !== null} onNumber={(next) => change(id, next)} />,
          }))}
          onMove={(from, to) => onChange(moved(chosen, from, to))}
          onRemove={(index) => onChange(chosen.filter((_, place) => place !== index))}
        />
      )}
      {chosen.length < maximumQuestions && (
        <div>
          <Button id="add-questions" variant="outline" aria-expanded={isAdding} onPress={() => setIsAdding(!isAdding)}>
            {t(isAdding ? "doneAdding" : "addQuestions")}
          </Button>
        </div>
      )}
      {isAdding && <Picker chosen={chosen} onAdd={(question) => onChange([...chosen, question])} />}
    </section>
  );
}

type ChosenQuestionProps = {
  place: number;
  id: string;
  number: number;
  found: BankQuestionSummary | undefined;
  isLoaded: boolean;
  onNumber: (number: number) => void;
};

function ChosenQuestion({ place, id, number, found, isLoaded, onNumber }: ChosenQuestionProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [isOpen, setIsOpen] = useState(false);
  const name = t("tests.question", { number: place });
  const newest = found?.latest ?? null;
  return (
    <>
      <p>
        <strong>{name}</strong> {found ? <Excerpt excerpt={found.excerpt} /> : isLoaded ? t("tests.notListed") : "…"}
      </p>
      {found && <QuestionFacts question={found} />}
      <div className={styles.row}>
        <span className={styles.note}>{t("items.version", { number })}</span>
        {newest !== null && newest > number && (
          <Button variant="outline" aria-label={`${t("tests.useNewest", { number: newest })}: ${name}`} onPress={() => onNumber(newest)}>
            {t("tests.useNewest", { number: newest })}
          </Button>
        )}
        <Button aria-expanded={isOpen} aria-label={`${t(isOpen ? "action.close" : "tests.look")}: ${name}`} onPress={() => setIsOpen(!isOpen)}>
          {t(isOpen ? "action.close" : "tests.look")}
        </Button>
        <Link href={linkedPagePath(locale, "bankQuestion", { questionId: id })} aria-label={`${t("tests.edit")}: ${name}`}>
          {t("tests.edit")}
        </Link>
      </div>
      {isOpen && <Look id={id} />}
    </>
  );
}

function Look({ id }: { id: string }) {
  const t = useTranslations();
  const { data, failure } = useOwn(`/bank-questions/${encodeURIComponent(id)}`, bankQuestionSchema);
  if (!data) return failure ? <FormProblem failure={failure} waitSeconds={0} /> : <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
  return (
    <div className={styles.preview}>
      {data.hasChanges && <p className={styles.note}>{t("tests.lookIsDraft")}</p>}
      <QuestionPreview content={data.content} />
    </div>
  );
}

/** Finished questions of the bank, to add one after another. */
function Picker({ chosen, onAdd }: { chosen: Chosen; onAdd: (question: Chosen[number]) => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const [filters, setFilters] = useState(noFilters);
  const path = withQuery("/bank-questions", filterQuery(filters));
  return (
    <div className={styles.box}>
      <h3>{t("tests.fromBank")}</h3>
      <FilterForm isInside filters={filters} onChange={setFilters} />
      <Found key={path} path={path} chosen={chosen} onAdd={onAdd} />
      <Link href={linkedPagePath(locale, "bankQuestion", { questionId: newQuestionId })}>{t("bank.write")}</Link>
    </div>
  );
}

function Found({ path, chosen, onAdd }: { path: `/${string}`; chosen: Chosen; onAdd: (question: Chosen[number]) => void }) {
  const t = useTranslations();
  const pages = useOwnPages(path, bankQuestionsResponseSchema);
  return (
    <ListOfPages pages={pages} label={t("tests.fromBank")} empty={<p>{t("bank.noneFound")}</p>}>
      {(question) => {
        const isChosen = chosen.some(({ id }) => id === question.id);
        const { latest } = question;
        return (
          <li key={question.id} className={styles.item}>
            <div className={styles.itemText}>
              <span id={`found-${question.id}`}>
                <Excerpt excerpt={question.excerpt} />
              </span>
              <QuestionFacts question={question} />
            </div>
            {latest === null ? (
              <span className={styles.note}>{t("items.notFinished")}</span>
            ) : (
              <Button
                variant="outline"
                aria-describedby={`found-${question.id}`}
                isDisabled={isChosen || chosen.length >= maximumQuestions}
                onPress={() => onAdd({ id: question.id, number: latest })}
              >
                {t(isChosen ? "tests.isAdded" : "tests.addOne")}
              </Button>
            )}
          </li>
        );
      }}
    </ListOfPages>
  );
}
