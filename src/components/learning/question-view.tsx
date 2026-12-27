"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Answer, QuestionContent } from "../../contracts/assessment";
import { Select } from "../controls/select";
import styles from "../publishing/publishing.module.css";
import { AnswerField, languagesOf, optionLetter, paperPartOf, PartFrame, type BankLanguage } from "./paper";
import { QuestionText } from "./question-text";
import question from "./question.module.css";

/** A question as a student sees it. Someone can try the answers, and nothing is kept or marked. */
export function QuestionPreview({ content }: { content: QuestionContent }) {
  const t = useTranslations();
  const languages = languagesOf(content);
  const [asked, setAsked] = useState<BankLanguage | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer | null>>({});
  const language = asked && languages.includes(asked) ? asked : (languages[0] ?? "en");
  return (
    <div className={question.question}>
      {languages.length > 1 && (
        <Select
          label={t("bank.previewLanguage")}
          placeholder={t("publishing.choose")}
          options={languages.map((id) => ({ id, label: t(`publishing.language.${id}`) }))}
          value={language}
          onChange={(key) => setAsked(key as BankLanguage)}
        />
      )}
      <QuestionText blocks={content.stem[language] ?? []} lang={language} />
      {content.parts.map((part, index) => {
        const paper = paperPartOf(part, language);
        return (
          <PartFrame key={`${part.id} ${part.kind}`} index={index} total={content.parts.length} marks={part.marks}>
            <QuestionText blocks={paper.prompt} lang={language} />
            <AnswerField part={paper} lang={language} answer={answers[part.id] ?? null} onChange={(answer) => setAnswers({ ...answers, [part.id]: answer })} />
          </PartFrame>
        );
      })}
    </div>
  );
}

/** A question with its answers, for whoever approves it. */
export function QuestionWithAnswers({ content }: { content: QuestionContent }) {
  const t = useTranslations();
  return (
    <div className={question.question}>
      {languagesOf(content).map((language) => (
        <div key={language} className={question.question}>
          <p className={styles.note}>{t(`publishing.language.${language}`)}</p>
          <QuestionText blocks={content.stem[language] ?? []} lang={language} />
          {content.parts.map((part, index) => (
            <PartFrame key={part.id} index={index} total={content.parts.length} marks={part.marks}>
              <QuestionText blocks={part.prompt[language] ?? []} lang={language} />
              {part.kind === "choice" && (
                <ul className={question.options}>
                  {part.options.map((option, place) => (
                    <li key={option.id} className={question.option}>
                      <span className={question.letter}>{optionLetter(place)}</span>
                      <span />
                      <span>
                        <QuestionText blocks={option.content[language] ?? []} lang={language} />
                        {part.correctIds.includes(option.id) && <span className={question.right}>{t("paper.rightAnswer")}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {part.kind === "number" && (
                <div className={question.answer}>
                  <strong>{t("paper.rightAnswer")}</strong>
                  <p>
                    {part.answer} {part.unit}
                    {Number(part.tolerance) !== 0 && ` ${t("paper.tolerance", { amount: part.tolerance })}`}
                  </p>
                </div>
              )}
              {part.kind === "written" && (part.guide[language]?.length ?? 0) > 0 && (
                <div className={question.answer}>
                  <strong>{t("paper.guide")}</strong>
                  <QuestionText blocks={part.guide[language] ?? []} lang={language} />
                </div>
              )}
              {(part.explanation[language]?.length ?? 0) > 0 && (
                <div className={question.answer}>
                  <strong>{t("paper.explanation")}</strong>
                  <QuestionText blocks={part.explanation[language] ?? []} lang={language} />
                </div>
              )}
            </PartFrame>
          ))}
        </div>
      ))}
      <p className={styles.note}>
        {content.topic} · {t(`bank.difficulties.${content.difficulty}`)} · {t(`bank.rightsKinds.${content.rights.kind}`)}
        {content.rights.note && `: ${content.rights.note}`}
      </p>
    </div>
  );
}
