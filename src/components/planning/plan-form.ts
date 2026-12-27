import { forms } from "../../contracts/catalogue";
import { savePlanRequestSchema, type DseLevel, type StudyPlan } from "../../contracts/planner";
import type { z } from "zod";
import { cleanWords } from "../learning/words";

/** The settings as they are typed. Numbers stay text until they are saved. */
export type PlanForm = {
  examYear: string;
  form: (typeof forms)[number] | "";
  subjects: { subject: string; target: DseLevel | ""; weakTopics: string }[];
  weekdayMinutes: string[];
  sessionMinutes: string;
  breakMinutes: string;
  weeklyGoalMinutes: string;
  hasDaily: boolean;
  dailyAt: string;
  weekly: boolean;
};

export function planFormOf({ settings, reminders }: StudyPlan): PlanForm {
  return {
    examYear: settings ? String(settings.examYear) : "",
    form: settings?.form ?? "",
    subjects: settings?.subjects.map(({ subject, target, weakTopics }) => ({ subject, target: target ?? "", weakTopics: weakTopics.join("\n") })) ?? [],
    weekdayMinutes: settings?.weekdayMinutes.map(String) ?? Array.from({ length: 7 }, () => ""),
    sessionMinutes: String(settings?.sessionMinutes ?? 30),
    breakMinutes: String(settings?.breakMinutes ?? 5),
    weeklyGoalMinutes: settings?.weeklyGoalMinutes == null ? "" : String(settings.weeklyGoalMinutes),
    hasDaily: reminders.dailyAt !== null,
    dailyAt: reminders.dailyAt ?? "18:30",
    weekly: reminders.weekly,
  };
}

const numberOf = (text: string) => (/^\d{1,5}$/.test(text.trim()) ? Number(text) : null);
const limits = { weekdayMinutes: [0, 720], sessionMinutes: [15, 120], breakMinutes: [0, 60], weeklyGoalMinutes: [0, 5040] } as const;
export type PlanProblem = { code: "required" | "tooManyTopics" | "topicTooLong" | "noSubjects" } | { code: "outOfRange"; min: number; max: number };

/** The request, or what is wrong with each field, by its name on the page. An empty day is a rest day. */
export function planRequestOf(form: PlanForm, version: number): { body: z.infer<typeof savePlanRequestSchema> } | { problems: Record<string, PlanProblem> } {
  const problems: Record<string, PlanProblem> = {};
  const number = (name: string, text: string, [min, max]: readonly [number, number]) => {
    const value = numberOf(text);
    if (value === null || value < min || value > max) problems[name] = text.trim() === "" ? { code: "required" } : { code: "outOfRange", min, max };
    return value ?? 0;
  };
  if (!form.examYear) problems.examYear = { code: "required" };
  if (!form.form) problems.form = { code: "required" };
  if (form.subjects.length === 0) problems.addSubject = { code: "noSubjects" };
  const subjects = form.subjects.map(({ subject, target, weakTopics }) => {
    const topics = [...new Set(weakTopics.split("\n").map(cleanWords).filter(Boolean))];
    if (topics.length > 10) problems[`weakTopics.${subject}`] = { code: "tooManyTopics" };
    else if (topics.some((topic) => topic.length > 100)) problems[`weakTopics.${subject}`] = { code: "topicTooLong" };
    return { subject, target: target || null, weakTopics: topics };
  });
  const weekdayMinutes = form.weekdayMinutes.map((text, index) => number(`weekday.${index}`, text.trim() || "0", limits.weekdayMinutes));
  const settings = {
    examYear: Number(form.examYear),
    form: form.form || forms[0],
    subjects,
    weekdayMinutes,
    sessionMinutes: number("sessionMinutes", form.sessionMinutes, limits.sessionMinutes),
    breakMinutes: number("breakMinutes", form.breakMinutes, limits.breakMinutes),
    weeklyGoalMinutes: form.weeklyGoalMinutes.trim() === "" ? null : number("weeklyGoalMinutes", form.weeklyGoalMinutes, limits.weeklyGoalMinutes),
  };
  if (form.hasDaily && !form.dailyAt) problems.dailyAt = { code: "required" };
  if (Object.keys(problems).length > 0) return { problems };
  return { body: { version, settings, reminders: { dailyAt: form.hasDaily ? form.dailyAt : null, weekly: form.weekly } } };
}
