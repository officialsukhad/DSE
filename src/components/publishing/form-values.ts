import type { TextBlock } from "../../contracts/catalogue";
import type { CourseDraft } from "../../contracts/publishing";
import type { Locale } from "../../i18n/locales";
import { blocksOf, textOf } from "./block-text";

/** A draft as the server keeps it, and the same draft as text in fields. Typing may be wrong for a while; the draft may not. */

export type Both<Value = string> = Record<Locale, Value>;

type Module = CourseDraft["modules"][number];
export type ModuleForm = Omit<Module, "lessons"> & {
  lessons: (Omit<Module["lessons"][number], "minutes"> & { minutes: string })[];
};

type FieldForm<Value, Key> = [Value] extends [Both<TextBlock[]>]
  ? Both
  : [Value] extends [readonly Module[]]
    ? ModuleForm[]
    : null extends Value
      ? Key extends "courseId"
        ? Value
        : string
      : Value;

/** Longer texts, numbers, prices, times and addresses are text while they are edited. The rest is the same. */
export type FormOf<Draft> = { [Key in keyof Draft]: FieldForm<Draft[Key], Key> };

const moments = ["startsAt", "enrolmentClosesAt"];
const numbers = ["examYear", "accessDays", "places"];
const hongKong = "+08:00";
const hongKongOffset = 8 * 3600 * 1000;

const isBlocks = (value: unknown): value is Both<TextBlock[]> =>
  typeof value === "object" && value !== null && "en" in value && Array.isArray(value.en);

/** What a date and time field holds, in Hong Kong time wherever the person is. */
export const momentText = (moment: string | null) =>
  moment === null ? "" : new Date(Date.parse(moment) + hongKongOffset).toISOString().slice(0, 16);

/** Null for an empty field, and for what is no date. */
export function momentOf(text: string): string | null {
  const time = Date.parse(`${text}:00${hongKong}`);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** `NaN` for what is no whole number, which every schema refuses. */
const numberOf = (text: string) => (text.trim() === "" ? null : /^\s*\d{1,9}\s*$/.test(text) ? Number(text) : NaN);

function priceOf(text: string) {
  if (text.trim() === "") return null;
  const amountCents = /^\s*\d{1,9}(\.\d{1,2})?\s*$/.test(text) ? Math.round(Number(text) * 100) : NaN;
  return { amountCents, currency: "HKD" };
}

export function formOf<Draft extends object>(draft: Draft): FormOf<Draft> {
  const entries = Object.entries(draft).map(([key, value]: [string, unknown]) => {
    if (isBlocks(value)) return [key, { en: textOf(value.en), "zh-HK": textOf(value["zh-HK"]) }];
    if (moments.includes(key)) return [key, momentText(value as string | null)];
    if (numbers.includes(key)) return [key, value === null ? "" : String(value)];
    if (key === "slug") return [key, value ?? ""];
    if (key === "price") return [key, value === null ? "" : String((value as NonNullable<CourseDraft["price"]>).amountCents / 100)];
    if (key === "modules") {
      return [
        key,
        (value as Module[]).map((module) => ({
          ...module,
          lessons: module.lessons.map((lesson) => ({ ...lesson, minutes: lesson.minutes === null ? "" : String(lesson.minutes) })),
        })),
      ];
    }
    return [key, value];
  });
  return Object.fromEntries(entries) as FormOf<Draft>;
}

/** What to check with the draft's schema. `blocks` names the fields that hold longer text. */
export function draftInput(form: object, blocks: readonly string[]): Record<string, unknown> {
  const entries = Object.entries(form).map(([key, value]: [string, unknown]) => {
    if (blocks.includes(key)) {
      const both = value as Both;
      return [key, { en: blocksOf(both.en), "zh-HK": blocksOf(both["zh-HK"]) }];
    }
    if (moments.includes(key)) return [key, momentOf(value as string)];
    if (numbers.includes(key)) return [key, numberOf(value as string)];
    if (key === "slug") return [key, (value as string).trim() || null];
    if (key === "price") return [key, priceOf(value as string)];
    if (key === "modules") {
      return [
        key,
        (value as ModuleForm[]).map((module) => ({
          ...module,
          lessons: module.lessons.map((lesson) => ({ ...lesson, minutes: numberOf(lesson.minutes) })),
        })),
      ];
    }
    return [key, value];
  });
  return Object.fromEntries(entries) as Record<string, unknown>;
}

/** The name in the page's language, or in the other one while that is missing. */
export const shownIn = (locale: Locale, text: Both): string => text[locale] || text[locale === "en" ? "zh-HK" : "en"];
