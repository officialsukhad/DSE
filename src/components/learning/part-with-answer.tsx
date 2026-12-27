"use client";

import { useTranslations } from "next-intl";
import type { Result } from "../../contracts/assessment";
import commerce from "../commerce/commerce.module.css";
import { GivenAnswer } from "./given-answer";
import { optionLetter } from "./option-letter";
import { QuestionText } from "./question-text";
import question from "./question.module.css";

type Part = Result["questions"][number]["parts"][number];

/** What was asked and answered, and what is right. Also in the Mistake Book. */
export function PartWithAnswer({ found: { part, answer, right, explanation, guide, comment }, lang, hasPrompt = true }: { found: Part; lang: string; hasPrompt?: boolean }) {
  const t = useTranslations("paper");
  return (
    <>
      {hasPrompt && <QuestionText blocks={part.prompt} lang={lang} />}
      {part.kind === "choice" ? (
        <ul className={question.options}>
          {part.options.map(({ id, content }, place) => {
            const isChosen = answer?.kind === "choice" && answer.optionIds.includes(id);
            const isRight = right?.optionIds.includes(id);
            return (
              <li key={id} className={question.option} data-chosen={isChosen || undefined}>
                <span className={question.letter}>{optionLetter(place)}</span>
                <span />
                <span>
                  <QuestionText blocks={content} lang={lang} />
                  {isRight && <span className={question.right}>{t("rightAnswer")}</span>}
                  {isChosen && <span className={question.chosen}>{t("answer")}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={question.answer}>
          <strong>{t("answer")}</strong>
          <GivenAnswer part={part} lang={lang} answer={answer} />
        </div>
      )}
      {part.kind === "choice" && !answer && <p className={commerce.note}>{t("noAnswer")}</p>}
      {right?.value != null && (
        <div className={question.answer}>
          <strong>{t("rightAnswer")}</strong>
          <p>{[right.value, part.kind === "number" && part.unit].filter(Boolean).join(" ")}</p>
        </div>
      )}
      {guide && guide.length > 0 && (
        <div className={question.answer}>
          <strong>{t("guide")}</strong>
          <QuestionText blocks={guide} lang={lang} />
        </div>
      )}
      {explanation.length > 0 && (
        <div className={question.answer}>
          <strong>{t("explanation")}</strong>
          <QuestionText blocks={explanation} lang={lang} />
        </div>
      )}
      {comment && (
        <div className={question.answer}>
          <strong>{t("comment")}</strong>
          <p className={question.words}>{comment}</p>
        </div>
      )}
    </>
  );
}
