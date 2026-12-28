import type { z } from "zod";
import type { FieldError } from "../../contracts/api";
import { fieldWordingKeys } from "../../contracts/errors";
import type { Translate } from "../identity/failure-wording";

const valueAt = (input: unknown, path: readonly PropertyKey[]) => path.reduce<unknown>((part, key) => (part as Record<PropertyKey, unknown> | null | undefined)?.[key], input);

/** What is wrong with each field, by its whole path, such as `items.2.title.en`. The first problem of a field counts. */
export function errorsOfInput(t: Translate, { issues }: z.ZodError, input: unknown, misfit?: string): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const value = valueAt(input, issue.path);
    let words = t("form.invalidFormat");
    if (value === undefined || value === null || (typeof value === "string" && value.trim() === "") || (Array.isArray(value) && value.length === 0)) words = t("form.required");
    else if (issue.code === "custom" && misfit) words = misfit;
    else if (issue.code === "too_small") words = typeof value === "string" ? t("form.tooShort", { min: Number(issue.minimum) }) : t("shared.atLeast", { min: Number(issue.minimum) });
    else if (issue.code === "too_big") words = typeof value === "string" ? t("form.tooLong", { max: Number(issue.maximum) }) : t("shared.atMost", { max: Number(issue.maximum) });
    errors[issue.path.join(".") || "form"] ??= words;
  }
  return errors;
}

/** The same from the server's reply. */
export function errorsOfReply(t: Translate, fields: readonly FieldError[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const { path, code, ...limits } of fields) errors[path] ??= t(fieldWordingKeys[code], limits);
  return errors;
}

/** A typed whole number. Text that is none becomes null, which every schema of a number refuses. */
export const wholeNumber = (text: string) => (/^\s*\d{1,12}\s*$/.test(text) ? Number(text) : null);
/** Typed dollars as cents. Null for what is no amount. */
export const centsTyped = (text: string) => (/^\s*\d{1,9}(\.\d{1,2})?\s*$/.test(text) ? Math.round(Number(text) * 100) : null);
