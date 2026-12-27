import type { FieldError } from "../../contracts/api";
import { questionContentSchema, type BankPart, type QuestionBlock, type QuestionContent, type rightsKinds } from "../../contracts/assessment";
import { fieldWordingKeys } from "../../contracts/errors";
import { isLocale, locales, type Locale } from "../../i18n/locales";
import type { Translate } from "../identity/failure-wording";
import type { Problem } from "../publishing/problems";
import { languagesOf, partLetter } from "./paper";
import { cleanWords } from "./words";

/** A question as it stands in the fields. Every text is there in both languages, and only the chosen ones are saved. */
export type BothBlocks = Record<Locale, QuestionBlock[]>;
export type PartForm = {
  id: string;
  kind: BankPart["kind"];
  marks: string;
  prompt: BothBlocks;
  explanation: BothBlocks;
  options: { id: string; content: BothBlocks }[];
  correctIds: string[];
  answer: string;
  tolerance: string;
  unit: string;
  guide: BothBlocks;
  canAttach: boolean;
};
export type QuestionForm = {
  subject: string;
  topic: string;
  difficulty: QuestionContent["difficulty"];
  paper: string;
  rights: { kind: (typeof rightsKinds)[number] | ""; note: string };
  languages: Locale[];
  stem: BothBlocks;
  parts: PartForm[];
};

export const noBlocks = (): BothBlocks => ({ en: [], "zh-HK": [] });
export const newOption = () => ({ id: crypto.randomUUID(), content: noBlocks() });
export const newPart = (kind: BankPart["kind"] = "choice"): PartForm => ({
  id: crypto.randomUUID(),
  kind,
  marks: "1",
  prompt: noBlocks(),
  explanation: noBlocks(),
  options: [newOption(), newOption(), newOption(), newOption()],
  correctIds: [],
  answer: "",
  tolerance: "0",
  unit: "",
  guide: noBlocks(),
  canAttach: false,
});
export const newQuestion = (locale: Locale): QuestionForm => ({
  subject: "",
  topic: "",
  difficulty: "medium",
  paper: "",
  rights: { kind: "", note: "" },
  languages: [locale],
  stem: noBlocks(),
  parts: [newPart()],
});

export const both = (text: Record<Locale, QuestionBlock[] | null>): BothBlocks => ({ en: text.en ?? [], "zh-HK": text["zh-HK"] ?? [] });

const isEmptyText = (text: Record<Locale, readonly QuestionBlock[] | null>) => locales.every((language) => !text[language]?.length);

/** A question with one part has one field for its words. They are saved in the part, where the server needs them. */
const hasOneText = ({ parts }: Pick<QuestionForm, "parts">) => parts.length === 1 && isEmptyText(parts[0]!.prompt);

export function questionFormOf(content: QuestionContent): QuestionForm {
  const languages = languagesOf(content);
  const isOne = content.parts.length === 1 && isEmptyText(content.stem);
  return {
    subject: content.subject,
    topic: content.topic,
    difficulty: content.difficulty,
    paper: content.paper ?? "",
    rights: content.rights,
    languages: languages.length > 0 ? languages : ["en"],
    stem: both(isOne ? content.parts[0]!.prompt : content.stem),
    parts: content.parts.map((part) => ({
      id: part.id,
      kind: part.kind,
      marks: String(part.marks),
      prompt: isOne ? noBlocks() : both(part.prompt),
      explanation: both(part.explanation),
      // The same for every kind, so that the form of what is saved is always the same.
      options: part.kind === "choice" ? part.options.map(({ id, content: text }) => ({ id, content: both(text) })) : [],
      correctIds: part.kind === "choice" ? part.correctIds : [],
      answer: part.kind === "number" ? part.answer : "",
      tolerance: part.kind === "number" ? part.tolerance : "0",
      unit: part.kind === "number" ? part.unit : "",
      guide: part.kind === "written" ? both(part.guide) : noBlocks(),
      canAttach: part.kind === "written" && part.canAttach,
    })),
  };
}

/** Drops what is empty. A picture without a description stays, so that someone is asked for it. */
export const kept = (blocks: readonly QuestionBlock[]): QuestionBlock[] =>
  blocks.flatMap((block): QuestionBlock[] => {
    if (block.kind === "picture") return [{ ...block, alt: cleanWords(block.alt).replaceAll("\n", " ") }];
    const text = cleanWords(block.text);
    return text ? [{ kind: "text", text }] : [];
  });

/** "1,200" and "１２" are numbers too. */
const plainNumber = (text: string) => text.normalize("NFKC").replaceAll(/[\s,]/g, "").replace("−", "-");
export const line = (text: string) => cleanWords(text).replaceAll(/\s*\n\s*/g, " ");

/** What to check with the schema of a question. */
export function questionInput(form: QuestionForm): unknown {
  const chosen = (text: BothBlocks) =>
    Object.fromEntries(locales.map((language) => [language, form.languages.includes(language) ? kept(text[language]) : null]));
  const isOne = hasOneText(form);
  return {
    subject: form.subject,
    topic: line(form.topic),
    difficulty: form.difficulty,
    paper: line(form.paper) || null,
    rights: { kind: form.rights.kind, note: line(form.rights.note) },
    stem: chosen(isOne ? noBlocks() : form.stem),
    parts: form.parts.map((part) => {
      const shape = { id: part.id, kind: part.kind, marks: /^\s*\d{1,3}\s*$/.test(part.marks) ? Number(part.marks) : NaN, prompt: chosen(isOne ? form.stem : part.prompt), explanation: chosen(part.explanation) };
      switch (part.kind) {
        case "choice":
          return { ...shape, options: part.options.map(({ id, content }) => ({ id, content: chosen(content) })), correctIds: part.correctIds };
        case "number":
          return { ...shape, answer: plainNumber(part.answer), tolerance: plainNumber(part.tolerance) || "0", unit: line(part.unit) };
        case "written":
          return { ...shape, guide: chosen(part.guide), canAttach: part.canAttach };
      }
    }),
  };
}

/** The field on the page for a place in the question. A place inside a text belongs to its box, or to its picture. */
export function questionField(path: readonly string[], form?: QuestionForm): string {
  let inside = path[0] === "content" ? path.slice(1) : path;
  if (form && hasOneText(form) && inside.slice(0, 3).join(".") === "parts.0.prompt") inside = ["stem", ...inside.slice(3)];
  const language = inside.findIndex(isLocale);
  if (language >= 0) return inside.slice(0, inside.at(-1) === "alt" ? language + 2 : language + 1).join(".");
  if (inside.includes("correctIds")) return inside.slice(0, inside.indexOf("correctIds") + 1).join(".");
  return inside.join(".");
}

export function questionFieldName(t: Translate, name: string): string {
  const path = name.split(".");
  const names: string[] = [];
  path.forEach((step, index) => {
    const before = path[index - 1];
    if (/^\d+$/.test(step)) {
      if (before === "parts") names.push(t("paper.part", { letter: partLetter(Number(step)) }));
      else if (before === "options") names.push(t("bank.option", { number: Number(step) + 1 }));
      else names.push(t("bank.picture"));
    } else if (isLocale(step)) names.push(t(`publishing.language.${step}`));
    else if (step !== "parts" && step !== "options" && step !== "content") {
      const key = `bank.field.${step}` as "bank.field.topic";
      names.push(t.has(key) ? t(key) : step);
    }
  });
  return names.join(", ");
}

export const firstOfEach = (problems: Problem[]) => problems.filter(({ name }, index) => problems.findIndex((other) => other.name === name) === index);

/** The question to send, or what keeps it from being saved. */
export function checkQuestion(form: QuestionForm, t: Translate): { content: QuestionContent } | { problems: Problem[] } {
  if (form.languages.length === 0) return { problems: [{ name: "languages", label: t("bank.field.languages"), message: t("form.required") }] };
  const input = questionInput(form);
  const result = questionContentSchema.safeParse(input);
  if (result.success) return { content: result.data };
  const problems = result.error.issues.map((issue): Problem => {
    const path = issue.path.map(String);
    const name = questionField(path, form);
    const value = path.reduce<unknown>((part, key) => (part as Record<string, unknown> | null)?.[key], input);
    const isEmpty = value === "" || value === null || (Array.isArray(value) && value.length === 0);
    const message = name.endsWith("correctIds")
      ? t("bank.chooseRight")
      : name.endsWith(".marks")
        ? t("form.outOfRange", { min: 1, max: 100 })
        : isEmpty
          ? t("form.required")
          : issue.code === "too_big" && issue.origin === "string"
            ? t("form.tooLong", { max: Number(issue.maximum) })
            : t("form.invalidFormat");
    return { name, label: questionFieldName(t, name), message };
  });
  return { problems: firstOfEach(problems) };
}

export const refusedQuestion = (fields: readonly FieldError[], t: Translate, form?: QuestionForm): Problem[] =>
  firstOfEach(
    fields.map(({ path, code, ...limits }) => {
      const name = questionField(path.split("."), form);
      return { name, label: questionFieldName(t, name), message: t(fieldWordingKeys[code], limits) };
    }),
  );

/** The fields that still have to be filled before a question can be finished. The server checks it again. */
export function missingIn({ rights, stem, parts }: QuestionContent): string[] {
  const missing: string[] = [];
  if (rights.kind !== "ownWork" && !rights.note) missing.push("rights.note");
  const isEmpty = (blocks: readonly QuestionBlock[] | null) => !blocks || blocks.length === 0;
  const isOne = parts.length === 1 && isEmptyText(stem);
  /** A text that nobody has to write is complete when every language has it, or none. */
  const isHalf = (text: Record<Locale, readonly QuestionBlock[] | null>, language: Locale) => !text[language]?.length && !isEmptyText(text);
  for (const language of languagesOf({ stem, parts })) {
    if (isHalf(stem, language)) missing.push(`stem.${language}`);
    parts.forEach((part, index) => {
      const place = `parts.${index}`;
      if (isEmpty(part.prompt[language])) missing.push(`${isOne ? "stem" : `${place}.prompt`}.${language}`);
      if (part.kind === "choice") {
        part.options.forEach(({ content }, option) => isEmpty(content[language]) && missing.push(`${place}.options.${option}.content.${language}`));
      }
      if (isHalf(part.explanation, language)) missing.push(`${place}.explanation.${language}`);
      if (part.kind === "written" && isEmpty(part.guide[language])) missing.push(`${place}.guide.${language}`);
    });
  }
  return missing;
}
