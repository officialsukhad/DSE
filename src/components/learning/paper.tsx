"use client";

import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import type { z } from "zod";
import type { Answer, paperPartSchema, QuestionContent } from "../../contracts/assessment";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { QuestionText } from "./question-text";
import styles from "./question.module.css";
import { cleanWords } from "./words";

export type PaperPart = z.infer<typeof paperPartSchema>;

/** A, B, C for the options, and a, b, c for the parts. */
export const optionLetter = (index: number) => String.fromCharCode(65 + index);
export const partLetter = (index: number) => `(${String.fromCharCode(97 + index)})`;

type PartFrameProps = {
  index: number;
  /** With one part, the question has no letters. */
  total: number;
  marks: number;
  children: ReactNode;
  /** Beside the marks, such as a flag. */
  beside?: ReactNode;
};

/** One part of a question, under its letter and marks. */
export function PartFrame({ index, total, marks, beside, children }: PartFrameProps) {
  const t = useTranslations("paper");
  return (
    <div className={styles.part}>
      <div className={styles.partHead}>
        {total > 1 && <h3>{t("part", { letter: partLetter(index) })}</h3>}
        <span>{t("marks", { count: marks })}</span>
        {beside}
      </div>
      {children}
    </div>
  );
}

type AnswerFieldProps = {
  part: PaperPart;
  lang: string;
  answer: Answer | null;
  onChange: (answer: Answer | null) => void;
  /** Under a written answer, such as its files. */
  children?: ReactNode;
};

/** What a student answers with. It never says whether an answer is right. */
export function AnswerField({ part, lang, answer, onChange, children }: AnswerFieldProps) {
  const t = useTranslations("paper");
  const id = useId();
  switch (part.kind) {
    case "choice": {
      const chosen = answer?.kind === "choice" ? answer.optionIds : [];
      const choose = (optionId: string, isOn: boolean) => {
        const others = part.chooseMany ? chosen.filter((other) => other !== optionId) : [];
        const optionIds = isOn ? [...others, optionId] : others;
        onChange(optionIds.length > 0 ? { kind: "choice", optionIds } : null);
      };
      return (
        <>
          <fieldset className={styles.options}>
            <legend>{t(part.chooseMany ? "chooseMany" : "chooseOne")}</legend>
            {part.options.map((option, index) => (
              <label key={option.id} className={styles.option}>
                <input
                  type={part.chooseMany ? "checkbox" : "radio"}
                  name={id}
                  value={option.id}
                  checked={chosen.includes(option.id)}
                  onChange={(event) => choose(option.id, event.target.checked)}
                />
                <span className={styles.letter}>{optionLetter(index)}</span>
                <QuestionText blocks={option.content} lang={lang} />
              </label>
            ))}
          </fieldset>
          {chosen.length > 0 && (
            <div>
              <Button onPress={() => onChange(null)}>{t("clear")}</Button>
            </div>
          )}
        </>
      );
    }
    case "number":
      return (
        <div className={styles.number}>
          <TextField
            label={part.unit ? t("answerIn", { unit: part.unit }) : t("answer")}
            autoComplete="off"
            maxLength={40}
            value={answer?.kind === "number" ? answer.typed : ""}
            onChange={(typed) => onChange(typed.trim() ? { kind: "number", typed } : null)}
          />
          {part.unit && (
            <span aria-hidden="true" className={styles.unit}>
              {part.unit}
            </span>
          )}
        </div>
      );
    case "written": {
      const { text, fileIds } = answer?.kind === "written" ? answer : { text: "", fileIds: [] };
      return (
        <>
          <TextField
            label={t("answer")}
            rows={8}
            maxLength={20_000}
            value={text}
            onChange={(typed) => onChange(typed || fileIds.length > 0 ? { kind: "written", text: typed, fileIds } : null)}
          />
          {children}
        </>
      );
    }
  }
}

/** Without what the server would refuse, such as characters that nobody can see. */
export const cleanAnswer = (answer: Answer | null): Answer | null =>
  answer?.kind === "number" ? { ...answer, typed: cleanWords(answer.typed).replaceAll("\n", " ") } : answer?.kind === "written" ? { ...answer, text: cleanWords(answer.text) } : answer;

export type BankLanguage = "en" | "zh-HK";

/** The languages in which a question has any text. */
export const languagesOf = ({ stem, parts }: Pick<QuestionContent, "stem" | "parts">): BankLanguage[] =>
  (["en", "zh-HK"] as const).filter((language) => stem[language] !== null || parts.some(({ prompt }) => prompt[language] !== null));

/** What a student gets of a part: no right answer, explanation or marking scheme. */
export function paperPartOf(part: QuestionContent["parts"][number], language: BankLanguage): PaperPart {
  const { id, marks } = part;
  const shape = { id, marks, prompt: part.prompt[language] ?? [] };
  switch (part.kind) {
    case "choice":
      return {
        ...shape,
        kind: "choice",
        options: part.options.map((option) => ({ id: option.id, content: option.content[language] ?? [] })),
        chooseMany: part.correctIds.length > 1,
      };
    case "number":
      return { ...shape, kind: "number", unit: part.unit };
    case "written":
      return { ...shape, kind: "written", canAttach: part.canAttach };
  }
}
