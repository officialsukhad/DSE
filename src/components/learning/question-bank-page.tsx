"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { bankQuestionsResponseSchema, difficulties, type BankQuestionSummary } from "../../contracts/assessment";
import { linkedPagePath } from "../../contracts/routes";
import { withQuery } from "../catalogue/public-read";
import { OwnList } from "../commerce/parts";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useSubjectChoices } from "../publishing/course-fields";
import styles from "../publishing/publishing.module.css";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { ItemState } from "./course-items";
import { newQuestionId } from "./question-page";
import { Words } from "./question-text";

const kinds = ["choice", "number", "written"] as const;
const any = "any";

/** P14a. The tutor's own questions. */
export function QuestionBankPage() {
  const t = useTranslations("bank");
  const locale = useLocale();
  const viewer = useWorkspaceViewer();
  return (
    <NeedsPermission anyOf={["bankQuestion.edit"]}>
      <StaffFrame title={t("title")} intro={t("intro")}>
        <div className={styles.row}>
          <Link className={commerce.action} href={linkedPagePath(locale, "bankQuestion", { questionId: newQuestionId })}>
            {t("write")}
          </Link>
          {viewer?.permissions.includes("bankQuestion.import") && <Link href={linkedPagePath(locale, "questionImports")}>{t("toImports")}</Link>}
        </div>
        <Questions />
      </StaffFrame>
    </NeedsPermission>
  );
}

export type QuestionFilters = { subject: string; difficulty: string; kind: string; q: string };
export const noFilters: QuestionFilters = { subject: any, difficulty: any, kind: any, q: "" };
const asked = (value: string) => (value === any ? undefined : value);
export const filterQuery = ({ subject, difficulty, kind, q }: QuestionFilters) => ({ subject: asked(subject), difficulty: asked(difficulty), kind: asked(kind), q: q.trim() || undefined });

function Questions() {
  const t = useTranslations();
  const [filters, setFilters] = useState(noFilters);
  const [archived, setArchived] = useState(false);
  const path = withQuery("/bank-questions", { ...filterQuery(filters), archived: archived ? "true" : undefined });
  const isFiltered = archived || JSON.stringify(filters) !== JSON.stringify(noFilters);
  return (
    <>
      <FilterForm filters={filters} onChange={setFilters}>
        <Select
          label={t("publishing.show")}
          placeholder={t("publishing.choose")}
          options={[
            { id: "current", label: t("items.current") },
            { id: "archived", label: t("publishing.state.archived") },
          ]}
          value={archived ? "archived" : "current"}
          onChange={(key) => setArchived(key === "archived")}
        />
      </FilterForm>
      <OwnList
        key={path}
        path={path}
        reply={bankQuestionsResponseSchema}
        label={t("bank.title")}
        empty={<StateMessage kind="empty" title={t(isFiltered ? "bank.noneFound" : "bank.none")} {...(!isFiltered && { message: t("bank.noneHelp") })} />}
      >
        {(question) => <QuestionRow key={question.id} question={question} />}
      </OwnList>
    </>
  );
}

type FilterFormProps = { filters: QuestionFilters; onChange: (filters: QuestionFilters) => void; children?: ReactNode; /** Already inside a form, which cannot hold another. */ isInside?: boolean };

/** Finds questions by what they are about. The words are searched for on pressing the button, the rest at once. */
export function FilterForm({ filters, onChange, children, isInside = false }: FilterFormProps) {
  const t = useTranslations();
  const { choices } = useSubjectChoices(filters.subject);
  const [words, setWords] = useState(filters.q);
  const every = { id: any, label: t("bank.any") };
  const choose = (part: Partial<QuestionFilters>) => onChange({ ...filters, ...part });
  const fields = (
    <>
      <div className={styles.pair}>
        <Select label={t("courseEditor.field.subject")} placeholder={t("publishing.choose")} options={[every, ...choices]} value={filters.subject} onChange={(key) => choose({ subject: String(key) })} />
        <Select
          label={t("bank.field.difficulty")}
          placeholder={t("publishing.choose")}
          options={[every, ...difficulties.map((id) => ({ id, label: t(`bank.difficulties.${id}`) }))]}
          value={filters.difficulty}
          onChange={(key) => choose({ difficulty: String(key) })}
        />
        <Select
          label={t("bank.field.kind")}
          placeholder={t("publishing.choose")}
          options={[every, ...kinds.map((id) => ({ id, label: t(`bank.kinds.${id}`) }))]}
          value={filters.kind}
          onChange={(key) => choose({ kind: String(key) })}
        />
        {children}
        <TextField
          label={t("bank.search")}
          maxLength={100}
          value={words}
          onChange={setWords}
          {...(isInside && {
            onKeyDown: (event: KeyboardEvent) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              choose({ q: words });
            },
          })}
        />
      </div>
      <div>
        <Button type={isInside ? "button" : "submit"} variant="outline" {...(isInside && { onPress: () => choose({ q: words }) })}>
          {t("bank.find")}
        </Button>
      </div>
    </>
  );
  if (isInside) {
    return (
      <div role="search" className={styles.stack}>
        {fields}
      </div>
    );
  }
  return (
    <form
      role="search"
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        choose({ q: words });
      }}
    >
      {fields}
    </form>
  );
}

/** The first words of a question, with its formulas, in the page's language or the one it has. */
export function Excerpt({ excerpt }: { excerpt: BankQuestionSummary["excerpt"] }) {
  const t = useTranslations("bank");
  const locale = useLocale();
  const other = locale === "en" ? "zh-HK" : "en";
  const lang = excerpt[locale] ? locale : other;
  const text = excerpt[lang];
  return text ? (
    <span lang={lang}>
      <Words>{text}</Words>
    </span>
  ) : (
    <>{t("noWords")}</>
  );
}

export function QuestionFacts({ question: { topic, difficulty, kinds: parts, marks } }: { question: BankQuestionSummary }) {
  const t = useTranslations();
  return (
    <span className={styles.note}>
      {[topic, t(`bank.difficulties.${difficulty}`), ...[...new Set(parts)].map((kind) => t(`bank.kinds.${kind}`)), t("paper.marks", { count: marks })].join(" · ")}
    </span>
  );
}

function QuestionRow({ question }: { question: BankQuestionSummary }) {
  const locale = useLocale();
  return (
    <li className={styles.item}>
      <div className={styles.itemText}>
        <Link href={linkedPagePath(locale, "bankQuestion", { questionId: question.id })}>
          <Excerpt excerpt={question.excerpt} />
        </Link>
        <QuestionFacts question={question} />
        <ItemState item={question} />
      </div>
    </li>
  );
}
