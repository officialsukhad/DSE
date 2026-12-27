import { describe, expect, it } from "vitest";
import { placeMaterial, placeMissed, type Facts, type Material } from "./place";

const nothing = { minutes: null, courseId: null, lessonId: null, taskId: null, until: null };
const lesson = (place: number, changes: Partial<Material> = {}): Material => ({
  ...nothing, kind: "lesson", subject: "mathematics", title: `Lesson ${place}`, minutes: 40, courseId: "course", lessonId: `lesson-${place}`, place, ...changes,
});
const lessons = (count: number, changes: Partial<Material> = {}) => Array.from({ length: count }, (_, i) => lesson(i + 1, changes));
const task = (title: string, until: number, place = 1): Material => ({ ...nothing, kind: "task", subject: "mathematics", title, taskId: title, until, place });
const subject = (key: string): Material => ({ ...nothing, kind: "subject", subject: key, title: key, place: 1 });
const settings: Facts["settings"] = {
  examYear: 2028, form: "s5", subjects: [{ subject: "mathematics", target: null, weakTopics: [] }], weekdayMinutes: [60, 60, 60, 60, 60, 60, 0], sessionMinutes: 45, breakMinutes: 10,
  weeklyGoalMinutes: null,
};
/** 4 January 2027 is a Monday. */
const facts = (changes: Partial<Facts> = {}, own: Partial<Facts["settings"]> = {}): Facts => ({
  settings: { ...settings, ...own }, today: "2027-01-04", days: 7, kept: new Map(), material: lessons(3), taken: new Set(), exams: new Map(), mostInADay: 30, ...changes,
});
const shown = ({ placed }: ReturnType<typeof placeMaterial>) => placed.map(({ day, title, reason }) => [day, title, reason]);

describe("a plan", () => {
  it("puts the next lesson of a course on each day with room, in order", () => {
    expect(shown(placeMaterial(facts()))).toEqual([[0, "Lesson 1", "nextLesson"], [1, "Lesson 2", "nextLesson"], [2, "Lesson 3", "nextLesson"]]);
  });

  it("is the same for the same facts", () => {
    const given = facts({ material: [...lessons(9), task("Essay", 3), subject("mathematics")] });
    expect(placeMaterial(given)).toEqual(placeMaterial(given));
  });

  it("never fills a day over its minutes, with the breaks and what stays", () => {
    const kept = new Map([[0, [30]], [1, [60]], [2, [200]]]);
    const minutes = [100, 60, 60, 95, 0, 50, 49];
    const weakTopics = ["One", "Two", "Three", "Four", "Five", "Six"];
    const { placed } = placeMaterial(
      facts({ kept, days: 28, material: [...lessons(30), subject("mathematics")] }, { weekdayMinutes: minutes, weeklyGoalMinutes: 5000, subjects: [{ subject: "mathematics", target: null, weakTopics }] }),
    );
    expect(placed.length).toBeGreaterThan(20);
    for (let day = 0; day < 28; day += 1) {
      const added = placed.filter((entry) => entry.day === day).map((entry) => entry.minutes);
      const all = [...(kept.get(day) ?? []), ...added];
      if (added.length > 0) expect(all.reduce((sum, each) => sum + each, 0) + (all.length - 1) * 10).toBeLessThanOrEqual(minutes[day % 7]!);
    }
    expect(placed.some(({ day }) => day % 7 === 4 || day === 1 || day === 2)).toBe(false);
  });

  it("starts with what is due, then weak topics, then mistakes, then lessons, then an even spread", () => {
    const mistakes: Material = { ...nothing, kind: "mistakes", subject: "mathematics", title: "Circles", place: 1 };
    const material = [subject("mathematics"), lesson(1), mistakes, task("Essay", 20), task("Late essay", -2, 0)];
    const found = placeMaterial(facts({ material }, { subjects: [{ subject: "mathematics", target: null, weakTopics: ["Algebra"] }] }));
    expect(shown(found)).toEqual([
      [0, "Late essay", "deadline"], [1, "Essay", "deadline"], [2, "Algebra", "weakTopic"], [3, "Circles", "recentMistakes"], [4, "Lesson 1", "nextLesson"], [5, "mathematics", "balance"],
    ]);
  });

  it("puts a subject first in the 30 days before its examination, and stops after its last one", () => {
    const two = [{ subject: "mathematics", target: null, weakTopics: ["Algebra"] }, { subject: "physics", target: null, weakTopics: [] }];
    const physics = lessons(5, { subject: "physics", courseId: "other" }).map((each) => ({ ...each, title: `Physics ${each.place}`, lessonId: `physics-${each.place}` }));
    const found = placeMaterial(facts({ material: physics, exams: new Map([["physics", { first: 1, last: 2 }]]) }, { subjects: two }));
    expect(shown(found)).toEqual([[0, "Physics 1", "nextLesson"], [1, "Physics 2", "nextLesson"], [2, "Physics 3", "nextLesson"], [3, "Algebra", "weakTopic"]]);
  });

  it("says what found no place, and never puts a task after its last day", () => {
    const { placed, notPlaced } = placeMaterial(facts({ kept: new Map([[0, [60]], [1, [60]]]), material: [task("Essay", 1), task("Other essay", 2, 2)] }));
    expect(placed.map(({ day, title }) => [day, title])).toEqual([[2, "Other essay"]]);
    expect(notPlaced).toEqual([{ title: "Essay", minutes: 45, due: 1 }]);
    expect(placeMaterial(facts({ material: [task("Essay", 9)] }, { weekdayMinutes: [0, 0, 0, 0, 0, 0, 0] }))).toEqual({ placed: [], notPlaced: [] });
  });

  it("cuts a long lesson into pieces that fit", () => {
    const pieces = (minutes: number, own = {}) => placeMaterial(facts({ material: [lesson(1, { minutes })] }, own)).placed.map((entry) => entry.minutes);
    expect(pieces(100)).toEqual([45, 45, 10]);
    expect(pieces(92)).toEqual([45, 45]);
    expect(pieces(40, { weekdayMinutes: [20, 20, 20, 20, 20, 20, 20] })).toEqual([20, 20]);
  });

  it("does not bring back what the student moved, finished or removed", () => {
    const first = placeMaterial(facts()).placed;
    // On the next day too, although every number of days is another one then.
    const next = placeMaterial(facts({ today: "2027-01-05", days: 6, material: [...lessons(3), subject("mathematics")], taken: new Set(first.map(({ thing }) => thing)) }));
    expect(next.placed.map(({ title }) => title)).toEqual(["mathematics"]);
    const again = placeMaterial(facts({ today: "2027-01-06", days: 5, material: [subject("mathematics")], taken: new Set(next.placed.map(({ thing }) => thing)) }));
    expect(again.placed).toEqual([]);
  });

  it("fills free time up to the goal of the week, one subject after the other", () => {
    const subjects = ["mathematics", "physics"].map((key) => ({ subject: key, target: null, weakTopics: [] }));
    const material = [subject("mathematics"), subject("physics")];
    const found = (weeklyGoalMinutes: number | null) => placeMaterial(facts({ material }, { subjects, weeklyGoalMinutes })).placed.map((entry) => entry.subject);
    expect(found(null)).toEqual(["mathematics", "physics"]);
    expect(found(180)).toEqual(["mathematics", "physics", "mathematics", "physics"]);
  });
});

describe("catching up", () => {
  const missed = (id: string, minutes: number) => ({ id, minutes });
  it("uses the next days with room, and leaves the rest", () => {
    const days = placeMissed([missed("a", 40), missed("b", 40), missed("c", 90), missed("d", 10)], facts({ kept: new Map([[0, [30]]]) }));
    expect(Object.fromEntries(days)).toEqual({ a: 1, b: 2, c: null, d: 0 });
  });
  it("puts nothing on a day without study, or on a day that is full of entries", () => {
    expect([...placeMissed([missed("a", 20)], facts({ today: "2027-01-10" })).values()]).toEqual([1]);
    expect([...placeMissed([missed("a", 5)], facts({ mostInADay: 1, kept: new Map([[0, [5]]]) })).values()]).toEqual([1]);
  });
});
