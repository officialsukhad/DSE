import type { z } from "zod";
import type { FieldError } from "../../contracts/api";
import { fieldWordingKeys } from "../../contracts/errors";
import { isLocale } from "../../i18n/locales";
import type { Translate } from "../identity/failure-wording";

/** Something to correct. `name` is the name of the field on the page. */
export type Problem = { name: string; label: string; message: string };

const ranges: Readonly<Record<string, { min: number; max: number }>> = {
  examYear: { min: 2000, max: 2100 },
  accessDays: { min: 1, max: 1825 },
  minutes: { min: 1, max: 600 },
  places: { min: 1, max: 1000 },
  price: { min: 1, max: 100_000 },
};
const maximumBlocks = 100;

/** Names a field in words, such as "Chapter 2, Lesson 1, Title, Chinese". */
type Describe = (t: Translate, path: readonly string[]) => string;

const inLanguage = (t: Translate, field: string, language: string) =>
  isLocale(language) ? t("publishing.inLanguage", { field, language: t(`publishing.language.${language}`) }) : field;

export const courseFieldName: Describe = (t, path) => {
  const lists = { modules: "module", lessons: "lesson", objectives: "objective", faqs: "faq" } as const;
  const names: string[] = [];
  path.forEach((part, index) => {
    const list = lists[path[index - 1] as keyof typeof lists];
    if (list && /^\d+$/.test(part)) names.push(t(`courseEditor.${list}`, { number: Number(part) + 1 }));
    else if (isLocale(part)) names.push(inLanguage(t, names.pop() ?? "", part));
    else if (!/^\d+$/.test(part) && !/^\d+$/.test(path[index + 1] ?? "")) {
      const key = `courseEditor.field.${part}` as "courseEditor.field.title";
      names.push(t.has(key) ? t(key) : part);
    }
  });
  return names.join(", ");
};

export const contentFieldName: Describe = (t, [field = "", language = ""]) => {
  const key = `content.field.${field}` as "content.field.title";
  return inLanguage(t, t.has(key) ? t(key) : field, language);
};

type Reading = { t: Translate; describe: Describe; blocks: readonly string[] };

/** The field on the page for a path in the draft. A place inside a longer text belongs to its one box. */
function fieldPath(path: readonly string[], blocks: readonly string[]): string[] {
  const inside = path[0] === "content" ? path.slice(1) : path;
  if (blocks.includes(inside[0] ?? "")) return inside.slice(0, 2);
  // What a lesson holds is chosen in one field.
  if (inside.includes("materials")) return inside.slice(0, inside.indexOf("materials") + 1);
  // An address of several pieces has one field.
  return inside[0] === "price" ? ["price"] : [...inside];
}

const firstOfEach = (problems: readonly Problem[]) =>
  problems.filter(({ name }, index) => problems.findIndex((other) => other.name === name) === index);

/** What keeps this input from being saved or published. */
export function problemsOf({ issues }: z.ZodError, input: unknown, { t, describe, blocks }: Reading): Problem[] {
  return firstOfEach(
    issues.map((issue) => {
      const whole = issue.path.map(String);
      const path = fieldPath(whole, blocks);
      const value = path.reduce<unknown>((part, key) => (part as Record<string, unknown> | null | undefined)?.[key], input);
      const range = ranges[path.at(-1) ?? ""];
      const isEmpty = value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
      const isBlocks = blocks.includes(path[0] ?? "");
      let message: string;
      if (isEmpty) message = t("form.required");
      else if (range) message = t("form.outOfRange", range);
      else if (whole.at(-1) === "href") message = t("publishing.badLink");
      else if (isBlocks && whole.length === path.length) message = t("publishing.tooManyParts", { max: maximumBlocks });
      else if (issue.code === "too_big" && issue.origin === "string") message = t("form.tooLong", { max: Number(issue.maximum) });
      else if (issue.code === "too_small" && issue.origin === "string") message = t("form.tooShort", { min: Number(issue.minimum) });
      // A list with a rule of its own, such as a bundle of at least two courses.
      else message = t(Array.isArray(value) ? "form.required" : "form.invalidFormat");
      return { name: path.join("."), label: describe(t, path), message };
    }),
  );
}

/** The same from the server's reply. */
export function refusedProblems(fields: readonly FieldError[], { t, describe, blocks }: Reading): Problem[] {
  return firstOfEach(
    fields.map(({ path: whole, code, ...limits }) => {
      const path = fieldPath(whole.split("."), blocks);
      const message =
        code === "ALREADY_USED" && path[0] === "slug"
          ? t("publishing.addressUsed")
          : code === "ALREADY_USED" && path[0] === "modules"
            ? t("courseEditor.identifierUsed")
            : path.at(-1) === "materials"
              ? t("materials.refused")
              : t(fieldWordingKeys[code], limits);
      return { name: path.join("."), label: describe(t, path), message };
    }),
  );
}
