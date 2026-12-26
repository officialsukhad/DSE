import type { useTranslations } from "next-intl";
import type { z } from "zod";
import type { FieldError } from "../../contracts/api";
import { errorDefinitions, fieldWordingKeys } from "../../contracts/errors";
import type { Failure } from "./api-client";

export type Translate = ReturnType<typeof useTranslations<never>>;

/** The waiting time is left to `FormProblem`, which counts it down. */
export function failureWording(t: Translate, failure: Failure): { title: string; message?: string } {
  switch (failure.code) {
    case "OFFLINE":
      return { title: t("error.offline.title"), message: t("error.offline.message") };
    case "LOST":
      return { title: t("error.timeout.title"), message: t("state.writeUnconfirmed") };
    case "RATE_LIMITED":
      return {
        title: t("error.rateLimited.title"),
        ...(failure.retryAfterSeconds === null && { message: t("error.rateLimited.messageWithoutSeconds") }),
      };
    case "INTERNAL":
      return {
        title: t("error.internal.title"),
        message:
          failure.requestId === null
            ? t("error.internal.messageWithoutRequestId")
            : t("error.internal.message", { requestId: failure.requestId }),
      };
    default: {
      const { wordingKey } = errorDefinitions[failure.code];
      return { title: t(`${wordingKey}.title`), message: t(`${wordingKey}.message`) };
    }
  }
}

/** Counts down the seconds of a short wait. The site's daily email total can mean a wait of many hours. */
export function waitWording(t: Translate, seconds: number): string {
  if (seconds <= 2 * 60) return t("error.rateLimited.message", { seconds });
  if (seconds <= 2 * 3600) return t("error.rateLimited.messageMinutes", { minutes: Math.ceil(seconds / 60) });
  return t("error.rateLimited.messageHours", { hours: Math.ceil(seconds / 3600) });
}

/** Wording by field name. A path such as `acceptedTerms.terms` belongs to the field `acceptedTerms`. */
export function fieldErrorWording(t: Translate, fields: readonly FieldError[]): Record<string, string> {
  const wording: Record<string, string> = {};
  for (const { path, code, ...limits } of fields) wording[path.split(".")[0]!] ??= t(fieldWordingKeys[code], limits);
  return wording;
}

/** The same field errors as the server's, for a request that the page can already see is wrong. */
export function fieldErrorsOf({ issues }: z.ZodError, input: Readonly<Record<string, unknown>>): FieldError[] {
  return issues.map((issue): FieldError => {
    const path = issue.path.join(".") || "form";
    const value = input[String(issue.path[0])];
    const isEmpty = value === undefined || value === null || (typeof value === "string" && value.trim() === "");
    if (isEmpty) return { path, code: "REQUIRED" };
    if (issue.code === "too_small") return { path, code: "TOO_SHORT", min: Number(issue.minimum) };
    if (issue.code === "too_big") return { path, code: "TOO_LONG", max: Number(issue.maximum) };
    return { path, code: "INVALID_FORMAT" };
  });
}
