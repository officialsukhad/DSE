import "server-only";
import type { PlanEntry, PlanSettings } from "../../contracts/planner";

/**
 * Decides what goes on which day. It reads no clock and no records, so the same facts always give the same plan.
 * A day is counted from 0, which is today.
 */

type Reason = NonNullable<PlanEntry["reason"]>;
export type About = { readonly kind: "none" } | { readonly kind: "lesson"; readonly courseId: string; readonly lessonId: string } | { readonly kind: "task"; readonly taskId: string };

export interface Material {
  readonly kind: "task" | "mistakes" | "lesson" | "subject";
  readonly subject: string;
  readonly title: string;
  readonly minutes: number | null;
  readonly courseId: string | null;
  readonly lessonId: string | null;
  readonly taskId: string | null;
  /** The last day on which it can be done, as a number of days from today. Below 0 is overdue. */
  readonly until: number | null;
  readonly place: number;
}

/** One session that the plan wants. `thing` is the same whenever the plan is worked out again. */
export interface Wish {
  readonly thing: string;
  readonly kind: "study" | "revision";
  readonly subject: string;
  readonly title: string;
  readonly minutes: number;
  readonly reason: Reason;
  readonly about: About;
}
interface Queued extends Wish {
  /** 0 goes first. */
  readonly rank: number;
  readonly from: number;
  readonly until: number;
  /** The day that the student has to know about when it finds no place. */
  readonly due: number | null;
  /** Of these only the first that is left can be placed, and one a day. */
  readonly line: string | null;
  /** A shorter one is still worth something. */
  readonly canShrink: boolean;
}

export interface Facts {
  readonly settings: PlanSettings;
  readonly today: string;
  readonly days: number;
  /** Minutes of what stays, by day. */
  readonly kept: ReadonlyMap<number, readonly number[]>;
  readonly material: readonly Material[];
  /** What the student has moved, finished, missed or removed. */
  readonly taken: ReadonlySet<string>;
  /** The first and last day of each subject's examinations. */
  readonly exams: ReadonlyMap<string, { readonly first: number; readonly last: number }>;
  readonly mostInADay: number;
}
export interface Placement {
  readonly placed: readonly (Wish & { readonly day: number })[];
  readonly notPlaced: readonly { readonly title: string; readonly minutes: number; readonly due: number | null }[];
}

const shortest = 15;
const examSoonDays = 30;

export const dayAfter = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
/** 0 for Monday. */
export const weekdayOf = (day: string) => (new Date(day).getUTCDay() + 6) % 7;

const sum = (minutes: readonly number[]) => minutes.reduce((total, each) => total + each, 0);
/** With the breaks between the sessions of one day. */
const minutesUsed = (minutes: readonly number[], breakMinutes: number) => sum(minutes) + Math.max(0, minutes.length - 1) * breakMinutes;
/** What is left of a day for one more session. */
const roomFor = (minutes: readonly number[], available: number, breakMinutes: number) =>
  available - minutesUsed(minutes, breakMinutes) - (minutes.length > 0 ? breakMinutes : 0);

export function placeMaterial(facts: Facts): Placement {
  const { settings, today, days, kept, taken, exams, mostInADay } = facts;
  const weekday = weekdayOf(today);
  const { weekdayMinutes, breakMinutes, weeklyGoalMinutes } = settings;
  const isOver = (subject: string, day: number) => day > (exams.get(subject)?.last ?? Infinity);
  const isExamSoon = (subject: string, day: number) => {
    const exam = exams.get(subject);
    return exam !== undefined && day >= exam.first - examSoonDays && day <= exam.last;
  };
  let queue = wishesFor(facts).filter(({ thing }) => !taken.has(thing));
  const placed: (Wish & { day: number })[] = [];
  const total = new Map<string, number>();

  for (let day = 0; day < days; day += 1) {
    const minutes = [...(kept.get(day) ?? [])];
    const available = weekdayMinutes[(weekday + day) % 7]!;
    const daily = new Map<string, number>();
    const lines = new Set<string>();
    while (minutes.length < mostInADay) {
      const room = roomFor(minutes, available, breakMinutes);
      const seen = new Set<string>();
      const candidates = queue.filter((wish) => {
        if (wish.line !== null) {
          if (seen.has(wish.line) || lines.has(wish.line)) return false;
          seen.add(wish.line);
        }
        if (day < wish.from || day > wish.until || isOver(wish.subject, day)) return false;
        return wish.minutes <= room || (wish.canShrink && room >= shortest);
      });
      if (candidates.length === 0) break;
      const order = (wish: Queued) => [
        wish.rank === 0 ? 0 : isExamSoon(wish.subject, day) ? 1 : wish.rank + 1,
        // An even spread over the subjects.
        daily.get(wish.subject) ?? 0,
        total.get(wish.subject) ?? 0,
      ];
      const next = candidates.reduce((best, wish) => (isBefore(order(wish), order(best)) ? wish : best));
      const { thing, kind, subject, title, reason, about, line } = next;
      const length = Math.min(next.minutes, room);
      queue = queue.filter((other) => other !== next);
      if (line !== null) lines.add(line);
      minutes.push(length);
      daily.set(subject, (daily.get(subject) ?? 0) + length);
      total.set(subject, (total.get(subject) ?? 0) + length);
      placed.push({ thing, kind, subject, title, minutes: length, reason: reason === "balance" && isExamSoon(subject, day) ? "examSoon" : reason, about, day });
    }
    // The spread over the subjects stops at the student's goal for the week. What has a reason of its own goes on.
    const monday = day - ((weekday + day) % 7);
    if (weeklyGoalMinutes !== null) {
      const inWeek = (other: number) => other >= monday && other < monday + 7;
      const planned = sum(placed.filter((entry) => inWeek(entry.day)).map((entry) => entry.minutes)) + sum([...kept].filter(([other]) => inWeek(other)).flatMap(([, each]) => each));
      if (planned >= weeklyGoalMinutes) queue = queue.filter((wish) => wish.reason !== "balance" || wish.from >= monday + 7 || isExamSoon(wish.subject, day));
    }
  }
  return {
    placed,
    // Nobody misses a session that only filled free time, or a lesson that can still wait.
    notPlaced: queue.filter((wish) => wish.reason !== "balance" && (wish.reason !== "nextLesson" || wish.until < days)).map(({ title, minutes, due }) => ({ title, minutes, due })),
  };
}

function isBefore(one: readonly number[], other: readonly number[]): boolean {
  const place = one.findIndex((value, i) => value !== other[i]);
  return place >= 0 && one[place]! < other[place]!;
}

function wishesFor({ settings, today, days, material }: Facts): Queued[] {
  const weekday = weekdayOf(today);
  const longest = Math.min(settings.sessionMinutes, Math.max(...settings.weekdayMinutes));
  if (longest < shortest) return [];
  const of = (kind: Material["kind"]) => material.filter((item) => item.kind === kind).sort((one, other) => one.place - other.place);
  const none = { kind: "none" } as const;
  /** `sunday` names a week in the same way on each of its days. */
  const weeks = Array.from({ length: days }, (_, day) => day)
    .filter((day) => day === 0 || (weekday + day) % 7 === 0)
    .map((from) => {
      const until = from + 6 - ((weekday + from) % 7);
      return { from, until, sunday: dayAfter(today, until) };
    });
  const session = { subject: "", kind: "revision", minutes: longest, about: none, due: null, line: null, canShrink: true } as const;

  const tasks = of("task").map((task): Queued => ({
    ...session, thing: `task:${task.taskId}`, kind: "study", subject: task.subject, title: task.title, reason: "deadline", about: { kind: "task", taskId: task.taskId! },
    rank: 0, from: 0, until: task.until !== null && task.until >= 0 ? task.until : days, due: task.until,
  }));
  const weekly = weeks.flatMap(({ from, until, sunday }) => {
    const week = { from, until };
    return [
      ...settings.subjects.flatMap(({ subject, weakTopics }) =>
        weakTopics.map((title): Queued => ({ ...session, ...week, thing: `weak:${subject}:${title}:${sunday}`, subject, title, reason: "weakTopic", rank: 1 })),
      ),
      ...of("mistakes").map(({ subject, title }): Queued => ({ ...session, ...week, thing: `mistakes:${subject}:${title}:${sunday}`, subject, title, reason: "recentMistakes", rank: 2 })),
    ];
  });
  const lessons = of("lesson").flatMap(({ subject, title, minutes, courseId, lessonId, until }) =>
    piecesOf(minutes ?? longest, longest).map((piece, i): Queued => ({
      ...session, thing: `lesson:${lessonId}:${i}`, kind: "study", subject, title, minutes: piece, reason: "nextLesson", about: { kind: "lesson", courseId: courseId!, lessonId: lessonId! },
      rank: 3, from: 0, until: until ?? days, due: until !== null && until < days ? until : null, line: courseId, canShrink: false,
    })),
  );
  const spread = weeks.flatMap(({ from, until, sunday }) =>
    of("subject").flatMap(({ subject, title }) =>
      // Without a goal, one session of each subject in a week. With one, as many as it takes.
      Array.from({ length: settings.weeklyGoalMinutes === null ? 1 : 7 }, (_, i): Queued => ({
        ...session, from, until, thing: `subject:${subject}:${sunday}:${i}`, subject, title, reason: "balance", rank: 4, line: `subject:${subject}`,
      })),
    ),
  );
  return [...tasks, ...weekly, ...lessons, ...spread];
}

/** A long lesson becomes several sessions. A short rest joins the last one. */
function piecesOf(minutes: number, longest: number): number[] {
  const pieces: number[] = [];
  for (let left = Math.max(5, minutes); left > 0; left -= longest) pieces.push(Math.min(left, longest));
  if (pieces.length > 1 && pieces.at(-1)! < 5) pieces.pop();
  return pieces;
}

/** Finds the first day with room for each missed entry, in this order. Null for one that finds none. */
export function placeMissed(
  missed: readonly { readonly id: string; readonly minutes: number }[],
  { settings: { weekdayMinutes, breakMinutes }, today, days, kept, mostInADay }: Pick<Facts, "settings" | "today" | "days" | "kept" | "mostInADay">,
): Map<string, number | null> {
  const planned = Array.from({ length: days }, (_, day) => [...(kept.get(day) ?? [])]);
  return new Map(
    missed.map(({ id, minutes }) => {
      const day = planned.findIndex((own, each) => own.length < mostInADay && roomFor(own, weekdayMinutes[(weekdayOf(today) + each) % 7]!, breakMinutes) >= minutes);
      planned[day]?.push(minutes);
      return [id, day < 0 ? null : day];
    }),
  );
}
