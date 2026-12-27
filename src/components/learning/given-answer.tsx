"use client";

import { useTranslations } from "next-intl";
import type { Answer } from "../../contracts/assessment";
import { AttachedFiles } from "./attached-files";
import { optionLetter, type PaperPart } from "./paper";
import { QuestionText } from "./question-text";
import question from "./question.module.css";

/** An answer to read, in the exam and in the results. */
export function GivenAnswer({ part, lang, answer }: { part: PaperPart; lang: string; answer: Answer | null }) {
  const t = useTranslations("paper");
  if (!answer) return <p>{t("noAnswer")}</p>;
  if (answer.kind === "number") return <p>{[answer.typed, part.kind === "number" && part.unit].filter(Boolean).join(" ")}</p>;
  if (answer.kind === "written") {
    return (
      <>
        <p className={question.words}>{answer.text}</p>
        <AttachedFiles ids={answer.fileIds} />
      </>
    );
  }
  if (part.kind !== "choice") return null;
  return (
    <ul className={question.options}>
      {part.options.map(
        ({ id, content }, index) =>
          answer.optionIds.includes(id) && (
            <li key={id} className={question.given}>
              <span className={question.letter}>{optionLetter(index)}</span>
              <QuestionText blocks={content} lang={lang} />
            </li>
          ),
      )}
    </ul>
  );
}
