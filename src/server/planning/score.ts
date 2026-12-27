import "server-only";
import type { z } from "zod";
import { dseSubjects, type Comparison, type DseSubject, type gradeSchema, type Requirement, type ScoreRule } from "../../contracts/jupas";
import { dseLevels, type DseLevel } from "../../contracts/planner";

/** Counts a score exactly as a programme's published rule says. It never says anything about a chance. */

export type Grade = z.infer<typeof gradeSchema>;
type Score = NonNullable<Comparison["items"][number]["score"]>;

const core: readonly DseSubject[] = ["chinese", "english", "mathematics", "citizenship"];
/** The extended part of Mathematics is an elective only where a rule names it. */
const neverAnyElective: readonly DseSubject[] = [...core, "m1m2", "appliedLearning", "otherLanguage"];
const isAtLeast = (level: DseLevel | null, least: DseLevel) => level !== null && dseLevels.indexOf(level) >= dseLevels.indexOf(least);

export function isMet(requirement: Requirement, grades: readonly Grade[]): boolean {
  switch (requirement.kind) {
    case "level":
      return grades.some(({ subject, level }) => subject === requirement.subject && isAtLeast(level, requirement.atLeast));
    case "attained":
      return grades.some(({ subject, level }) => subject === "citizenship" && isAtLeast(level, "1"));
    case "oneOf": {
      const { subjects, atLeast, count } = requirement;
      const counts = (subject: DseSubject) => (subjects.length > 0 ? subjects.includes(subject) : !neverAnyElective.includes(subject));
      return grades.filter(({ subject, level }) => counts(subject) && isAtLeast(level, atLeast)).length >= count;
    }
  }
}

/** Null when a step finds too few subjects. */
export function countScore(rule: ScoreRule, grades: readonly Grade[]): Omit<Score, "highest"> | null {
  const left = grades
    .flatMap(({ subject, level }) => (level === null || rule.excluded.includes(subject) ? [] : [{ subject, points: rule.points[level] ?? 0, own: rule.weights[subject] ?? 100 }]))
    // Ties go to the subject that comes first, because sorting keeps the order.
    .sort((one, other) => dseSubjects.indexOf(one.subject) - dseSubjects.indexOf(other.subject));
  const counted: Score["counted"] = [];
  /** Points, the step's weight and the subject's weight are all hundredths. */
  let millionths = 0;
  for (const { count, subjects, weight } of rule.steps) {
    const best = left
      .filter(({ subject }) => subjects.length === 0 || subjects.includes(subject))
      .sort((one, other) => other.points * other.own - one.points * one.own)
      .slice(0, count);
    if (best.length < count) return null;
    for (const subject of best) {
      left.splice(left.indexOf(subject), 1);
      millionths += subject.points * weight * subject.own;
      counted.push({ subject: subject.subject, points: subject.points, weight: Math.round((weight * subject.own) / 100) });
    }
  }
  return { total: Math.floor((millionths + 5000) / 10_000), counted };
}

/** The best that the rule allows: the highest level in every subject. */
export function highestScore(rule: ScoreRule): number | null {
  const best = (Object.keys(rule.points) as DseLevel[]).reduce<DseLevel | null>((top, level) => (top === null || rule.points[level]! > rule.points[top]! ? level : top), null);
  if (best === null) return null;
  const all = dseSubjects.filter((subject) => subject !== "appliedLearning" && subject !== "otherLanguage").map((subject): Grade => ({ subject, level: best, name: null }));
  return countScore(rule, all)?.total ?? null;
}

export function compare({ requirements, scoreRule }: { readonly requirements: readonly Requirement[]; readonly scoreRule: ScoreRule | null }, grades: readonly Grade[]) {
  const found = scoreRule && countScore(scoreRule, grades);
  const highest = scoreRule && highestScore(scoreRule);
  return {
    requirements: requirements.map((requirement) => ({ requirement, isMet: isMet(requirement, grades) })),
    score: found && highest ? { ...found, highest } : null,
  };
}
