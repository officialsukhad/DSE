import type { FieldError } from "../../contracts/api";
import type { QuestionBlock } from "../../contracts/assessment";
import { fieldWordingKeys } from "../../contracts/errors";
import { taskContentSchema, type TaskContent } from "../../contracts/marking";
import { isLocale, locales, type Locale } from "../../i18n/locales";
import type { Translate } from "../identity/failure-wording";
import type { Both } from "../publishing/form-values";
import type { Problem } from "../publishing/problems";
import { both, firstOfEach, kept, line, noBlocks, type BothBlocks } from "./question-form";

export type CriterionForm = { id: string; name: Both; maximum: string; description: BothBlocks };
/** A task as it stands in the fields. Every text is there in both languages, and only the chosen ones are saved. */
export type TaskForm = Pick<TaskContent, "title" | "kind" | "late" | "canAttach" | "markedBy" | "fileIds"> & {
  languages: Locale[];
  prompt: BothBlocks;
  guide: BothBlocks;
  exampleAnswer: BothBlocks;
  from: string;
  to: string;
  minutes: string;
  dueAfterDays: string;
  criteria: CriterionForm[];
};

export const newCriterion = (name: Both = { en: "", "zh-HK": "" }): CriterionForm => ({ id: crypto.randomUUID(), name, maximum: "10", description: noBlocks() });

/** What a new task starts with. It needs one point to look at, which the tutor changes. */
export const emptyTask = (title: Both, kind: TaskContent["kind"], locale: Locale): TaskContent => ({
  title,
  kind,
  prompt: { en: null, "zh-HK": null, [locale]: [] },
  fileIds: [],
  length: null,
  minutes: null,
  dueAfterDays: null,
  late: "accept",
  canAttach: false,
  markedBy: "self",
  criteria: [{ id: crypto.randomUUID(), name: { en: "Content", "zh-HK": "內容" }, maximum: 10, description: { en: null, "zh-HK": null } }],
  guide: { en: null, "zh-HK": null, [locale]: [] },
  exampleAnswer: { en: null, "zh-HK": null },
});

/** A text stands for its language even while it is empty. */
export const taskLanguages = ({ prompt }: Pick<TaskContent, "prompt">): Locale[] => locales.filter((language) => prompt[language] !== null);
const typed = (number: number | null | undefined) => (number === null || number === undefined ? "" : String(number));

export function taskFormOf(content: TaskContent): TaskForm {
  const { title, kind, late, canAttach, markedBy, fileIds, length, minutes, dueAfterDays } = content;
  const languages = taskLanguages(content);
  return {
    ...{ title, kind, late, canAttach, markedBy, fileIds },
    languages: languages.length > 0 ? languages : ["en"],
    prompt: both(content.prompt),
    guide: both(content.guide),
    exampleAnswer: both(content.exampleAnswer),
    from: typed(length?.from),
    to: typed(length?.to),
    minutes: typed(minutes),
    dueAfterDays: typed(dueAfterDays),
    criteria: content.criteria.map(({ id, name, maximum, description }) => ({ id, name, maximum: String(maximum), description: both(description) })),
  };
}

const whole = (text: string) => (/^\s*\d{1,6}\s*$/.test(text) ? Number(text) : NaN);
const wholeOrNone = (text: string) => (text.trim() === "" ? null : whole(text));

/** What to check with the schema of a task. */
export function taskInput(form: TaskForm): unknown {
  const { title, kind, late, canAttach, markedBy, fileIds, languages, from, to } = form;
  const chosen = (text: BothBlocks, isOptional = false) =>
    Object.fromEntries(
      locales.map((language) => {
        const blocks = languages.includes(language) ? kept(text[language]) : null;
        return [language, isOptional && blocks?.length === 0 ? null : blocks];
      }),
    );
  const names = (name: Both) => ({ en: line(name.en), "zh-HK": line(name["zh-HK"]) });
  return {
    ...{ kind, late, canAttach, markedBy, fileIds },
    title: names(title),
    prompt: chosen(form.prompt),
    guide: chosen(form.guide),
    exampleAnswer: chosen(form.exampleAnswer, true),
    length: from.trim() || to.trim() ? { from: whole(from), to: whole(to) } : null,
    minutes: wholeOrNone(form.minutes),
    dueAfterDays: wholeOrNone(form.dueAfterDays),
    criteria: form.criteria.map(({ id, name, maximum, description }) => ({ id, name: names(name), maximum: whole(maximum), description: chosen(description, true) })),
  };
}

const ranges: Record<string, { min: number; max: number }> = {
  minutes: { min: 5, max: 300 },
  dueAfterDays: { min: 1, max: 1825 },
  maximum: { min: 1, max: 100 },
};

/** The field on the page for a place in the task. A place inside a text belongs to its box, or to its picture. */
function taskField(path: readonly string[]): string {
  const inside = path[0] === "content" ? path.slice(1) : path;
  const language = inside.findIndex(isLocale);
  if (language >= 0) return inside.slice(0, inside.at(-1) === "alt" ? language + 2 : language + 1).join(".");
  // The two numbers are wrong together when the second is smaller.
  if (inside[0] === "length") return inside[1] ? `length.${inside[1]}` : "length.to";
  return inside[0] === "fileIds" ? "fileIds" : inside.join(".");
}

export function taskFieldName(t: Translate, name: string): string {
  return name
    .split(".")
    .flatMap((step, index, path) => {
      if (/^\d+$/.test(step)) return path[index - 1] === "criteria" ? [t("tasks.criterion", { number: Number(step) + 1 })] : [t("bank.picture")];
      if (isLocale(step)) return [t(`publishing.language.${step}`)];
      if (step === "length" || (step === "criteria" && path.length > 1)) return [];
      const key = `tasks.field.${step}` as "tasks.field.prompt";
      return [t.has(key) ? t(key) : step];
    })
    .join(", ");
}

/** The task to send, or what keeps it from being saved. */
export function checkTask(form: TaskForm, t: Translate): { content: TaskContent } | { problems: Problem[] } {
  if (form.languages.length === 0) return { problems: [{ name: "languages", label: t("bank.field.languages"), message: t("form.required") }] };
  const input = taskInput(form);
  const result = taskContentSchema.safeParse(input);
  if (result.success) return { content: result.data };
  const problems = result.error.issues.map((issue): Problem => {
    const path = issue.path.map(String);
    const name = taskField(path);
    const value = path.reduce<unknown>((part, key) => (part as Record<string, unknown> | null)?.[key], input);
    const isEmpty = value === "" || value === null || (Array.isArray(value) && value.length === 0);
    const range = ranges[path.at(-1) ?? ""];
    const message = range
      ? t("form.outOfRange", range)
      : name.startsWith("length")
        ? t("tasks.lengthWrong")
        : isEmpty
          ? t("form.required")
          : issue.code === "too_big" && issue.origin === "string"
            ? t("form.tooLong", { max: Number(issue.maximum) })
            : t("form.invalidFormat");
    return { name, label: taskFieldName(t, name), message };
  });
  return { problems: firstOfEach(problems) };
}

export const refusedTask = (fields: readonly FieldError[], t: Translate): Problem[] =>
  firstOfEach(
    fields.map(({ path, code, ...limits }) => {
      const name = taskField(path.split("."));
      return { name, label: taskFieldName(t, name), message: t(fieldWordingKeys[code], limits) };
    }),
  );

/** The fields that still have to be filled before a task can be finished. The server checks it again. */
export function missingInTask(content: TaskContent): string[] {
  const isEmpty = (blocks: readonly QuestionBlock[] | null) => !blocks || blocks.length === 0;
  const languages = taskLanguages(content);
  // Nobody has to write these. What one language has, the other needs too.
  const optional = [["exampleAnswer", content.exampleAnswer], ...content.criteria.map(({ description }, index) => [`criteria.${index}.description`, description] as const)] as const;
  return (languages.length > 0 ? languages : (["en"] as const)).flatMap((language) => [
    ...(["prompt", "guide"] as const).filter((field) => isEmpty(content[field][language])).map((field) => `${field}.${language}`),
    ...optional.filter(([, text]) => isEmpty(text[language]) && !(isEmpty(text.en) && isEmpty(text["zh-HK"]))).map(([name]) => `${name}.${language}`),
  ]);
}
