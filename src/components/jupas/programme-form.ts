import type { DseSubject, ManagedProgramme, Requirement } from "../../contracts/jupas";
import { dseLevels, type DseLevel } from "../../contracts/planner";
import { cleanWords } from "../learning/words";
import { sourceFormOf, sourceOf, type SourceForm } from "../planning/release-parts";
import { shownHundredths, typedHundredths } from "./score";

/** A programme as it is typed. Every number is text, so that nothing half typed is lost. */
export type ProgrammeForm = {
  code: string;
  titleEn: string;
  titleZh: string;
  institutionEn: string;
  institutionZh: string;
  area: ManagedProgramme["area"];
  requirements: { key: string; kind: Requirement["kind"]; subject: DseSubject; subjects: DseSubject[]; count: string; atLeast: DseLevel }[];
  hasRule: boolean;
  points: Record<DseLevel, string>;
  steps: { key: string; count: string; subjects: DseSubject[]; weight: string }[];
  weights: { key: string; subject: DseSubject; weight: string }[];
  excluded: DseSubject[];
  earlier: { key: string; year: string; kind: ManagedProgramme["earlierScores"][number]["kind"]; score: string }[];
  source: SourceForm;
};

const noPoints = Object.fromEntries(dseLevels.map((level) => [level, ""])) as Record<DseLevel, string>;

export function programmeFormOf(programme: ManagedProgramme | null): ProgrammeForm {
  const rule = programme?.scoreRule ?? null;
  return {
    code: programme?.code ?? "",
    titleEn: programme?.title.en ?? "",
    titleZh: programme?.title["zh-HK"] ?? "",
    institutionEn: programme?.institution.en ?? "",
    institutionZh: programme?.institution["zh-HK"] ?? "",
    area: programme?.area ?? "other",
    requirements: (programme?.requirements ?? []).map((one, index) => ({
      key: `r${index}`,
      kind: one.kind,
      subject: one.kind === "level" ? one.subject : "chinese",
      subjects: one.kind === "oneOf" ? one.subjects : [],
      count: one.kind === "oneOf" ? String(one.count) : "1",
      atLeast: one.kind === "attained" ? "3" : one.atLeast,
    })),
    hasRule: rule !== null,
    points: { ...noPoints, ...Object.fromEntries(Object.entries(rule?.points ?? {}).map(([level, value]) => [level, shownHundredths(value!)])) },
    steps: (rule?.steps ?? []).map(({ count, subjects, weight }, index) => ({ key: `s${index}`, count: String(count), subjects, weight: shownHundredths(weight) })),
    weights: Object.entries(rule?.weights ?? {}).map(([subject, weight]) => ({ key: subject, subject: subject as DseSubject, weight: shownHundredths(weight!) })),
    excluded: rule?.excluded ?? [],
    earlier: (programme?.earlierScores ?? []).map(({ year, kind, score }, index) => ({ key: `e${index}`, year: String(year), kind, score: shownHundredths(score) })),
    source: sourceFormOf(programme?.source ?? null),
  };
}

const whole = (text: string) => (/^\s*\d{1,4}\s*$/.test(text) ? Number(text) : null);

/** What is sent. A number that is none becomes null, which the format refuses at its own field. */
export function programmeOf(form: ProgrammeForm, revision: number): unknown {
  return {
    revision,
    code: form.code.trim().toUpperCase(),
    title: { en: cleanWords(form.titleEn), "zh-HK": cleanWords(form.titleZh) },
    institution: { en: cleanWords(form.institutionEn), "zh-HK": cleanWords(form.institutionZh) },
    area: form.area,
    requirements: form.requirements.map(({ kind, subject, subjects, count, atLeast }) =>
      kind === "level" ? { kind, subject, atLeast } : kind === "attained" ? { kind } : { kind, count: whole(count), subjects, atLeast },
    ),
    scoreRule: form.hasRule
      ? {
          points: Object.fromEntries(dseLevels.filter((level) => form.points[level].trim() !== "").map((level) => [level, typedHundredths(form.points[level])])),
          steps: form.steps.map(({ count, subjects, weight }) => ({ count: whole(count), subjects, weight: typedHundredths(weight) })),
          weights: Object.fromEntries(form.weights.map(({ subject, weight }) => [subject, typedHundredths(weight)])),
          excluded: form.excluded,
        }
      : null,
    earlierScores: form.earlier.map(({ year, kind, score }) => ({ year: whole(year), kind, score: typedHundredths(score) })),
    source: sourceOf(form.source),
  };
}
