"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { TaskContent } from "../../contracts/marking";
import type { Locale } from "../../i18n/locales";
import { Select } from "../controls/select";
import styles from "../publishing/publishing.module.css";
import { AttachedFiles } from "./attached-files";
import { QuestionText } from "./question-text";
import question from "./question.module.css";
import { taskLanguages } from "./task-form";

type InLanguageProps = { content: TaskContent; language: Locale };

function Asked({ content: { prompt, criteria }, language }: InLanguageProps) {
  const t = useTranslations();
  return (
    <>
      <QuestionText blocks={prompt[language] ?? []} lang={language} />
      <ul className={question.options}>
        {criteria.map(({ id, name, maximum, description }) => (
          <li key={id}>
            <strong lang={language}>{name[language]}</strong> <span className={styles.note}>{t("paper.marks", { count: maximum })}</span>
            <QuestionText blocks={description[language] ?? []} lang={language} />
          </li>
        ))}
      </ul>
    </>
  );
}

function Afterwards({ content: { guide, exampleAnswer }, language }: InLanguageProps) {
  const t = useTranslations();
  return ([["paper.guide", guide], ["tasks.field.exampleAnswer", exampleAnswer]] as const).map(
    ([label, text]) =>
      (text[language]?.length ?? 0) > 0 && (
        <div key={label} className={question.answer}>
          <strong>{t(label)}</strong>
          <QuestionText blocks={text[language] ?? []} lang={language} />
        </div>
      ),
  );
}

/** The rules of a task in one line. */
function Rules({ content: { kind, length, minutes, dueAfterDays, late, canAttach } }: { content: TaskContent }) {
  const t = useTranslations();
  const facts = [
    t(`tasks.kinds.${kind}`),
    length && t("tasks.length", length),
    minutes !== null && t("tests.minutes", { count: minutes }),
    dueAfterDays !== null && `${t("tasks.due", { count: dueAfterDays })} (${t(`tasks.late.${late}`)})`,
    canAttach && t("bank.canAttach"),
  ];
  return <p className={styles.note}>{facts.filter(Boolean).join(" · ")}</p>;
}

/** As a student sees it: first what is asked, and after handing in the marking scheme. */
export function TaskPreview({ content }: { content: TaskContent }) {
  const t = useTranslations();
  const languages = taskLanguages(content);
  const [asked, setAsked] = useState<Locale | null>(null);
  const language = asked && languages.includes(asked) ? asked : (languages[0] ?? "en");
  return (
    <div className={question.question}>
      {languages.length > 1 && (
        <Select
          label={t("bank.previewLanguage")}
          placeholder={t("publishing.choose")}
          options={languages.map((id) => ({ id, label: t(`publishing.language.${id}`) }))}
          value={language}
          onChange={(key) => setAsked(key as Locale)}
        />
      )}
      <Rules content={content} />
      <Asked content={content} language={language} />
      <h3>{t("tasks.afterwards")}</h3>
      <Afterwards content={content} language={language} />
    </div>
  );
}

/** The whole task in every language it has, for whoever approves it. */
export function TaskWithAnswers({ content }: { content: TaskContent }) {
  const t = useTranslations();
  return (
    <div className={question.question}>
      <Rules content={content} />
      <AttachedFiles title={t("tasks.field.fileIds")} ids={content.fileIds} />
      {taskLanguages(content).map((language) => (
        <div key={language} className={question.question}>
          <p className={styles.note}>{t(`publishing.language.${language}`)}</p>
          <Asked content={content} language={language} />
          <Afterwards content={content} language={language} />
        </div>
      ))}
    </div>
  );
}
