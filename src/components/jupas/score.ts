import type { useTranslations } from "next-intl";
import type { DseSubject, Requirement } from "../../contracts/jupas";

/** Whole hundredths in words: 2205 is "22.05", and 150 is "1.5". */
export const shownHundredths = (value: number) => (value / 100).toFixed(2).replace(/\.?0+$/, "");
/** What was typed, as whole hundredths. Null for what is no number with at most two decimals. */
export const typedHundredths = (text: string) => (/^\s*\d{1,3}(\.\d{1,2})?\s*$/.test(text) ? Math.round(Number(text) * 100) : null);

export type JupasWords = ReturnType<typeof useTranslations<"jupas">>;

/** One requirement as a sentence. */
export function requirementWords(t: JupasWords, listed: (names: string[]) => string, requirement: Requirement): string {
  const nameOf = (subject: DseSubject) => t(`subjects.${subject}`);
  switch (requirement.kind) {
    case "level":
      return t("requirement.level", { subject: nameOf(requirement.subject), level: requirement.atLeast });
    case "attained":
      return t("requirement.attained", { subject: nameOf("citizenship") });
    case "oneOf":
      return requirement.subjects.length === 0
        ? t("requirement.anyElective", { count: requirement.count, level: requirement.atLeast })
        : t("requirement.oneOf", { count: requirement.count, subjects: listed(requirement.subjects.map(nameOf)), level: requirement.atLeast });
  }
}
