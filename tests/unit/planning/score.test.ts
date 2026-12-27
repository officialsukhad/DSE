import { describe, expect, it } from "vitest";
import type { ScoreRule } from "../../../src/contracts/jupas";
import { exampleComparison, exampleJupasPlan, exampleProgramme } from "../../support/operations-examples";
import { compare, countScore, highestScore, isMet, type Grade } from "../../../src/server/planning/score";

const grades = exampleJupasPlan.scenarios[0]!.grades;
const rule = exampleProgramme.scoreRule!;
const grade = (subject: Grade["subject"], level: Grade["level"]): Grade => ({ subject, level, name: null });
const simple = (steps: ScoreRule["steps"], changes: Partial<ScoreRule> = {}): ScoreRule => ({ points: { "3": 300, "4": 400, "5": 500 }, steps, weights: {}, excluded: [], ...changes });
const best = (count: number, weight = 100) => ({ count, subjects: [], weight });

describe("a score", () => {
  it("is the one that both sides worked out by hand", () => {
    const { requirements, score } = exampleComparison.items[0]!;
    expect(compare(exampleProgramme, grades)).toEqual({ requirements, score });
  });

  it("takes no subject twice, and gives a tie to the subject that comes first", () => {
    const counted = countScore(simple([best(1), best(1)]), [grade("physics", "4"), grade("biology", "4"), grade("history", "3")])!;
    expect(counted.counted.map(({ subject }) => subject)).toEqual(["biology", "physics"]);
  });

  it("compares subjects by points times weight, not by points", () => {
    expect(countScore(simple([best(1)], { weights: { physics: 150 } }), [grade("biology", "5"), grade("physics", "4")])).toEqual({
      total: 600, counted: [{ subject: "physics", points: 400, weight: 150 }],
    });
  });

  it("is rounded half up once, at the end", () => {
    // 3 x 1.01 x 1.05 = 3.1815, and 4 x 1.01 x 1.05 = 4.242: together 7.4235.
    const uneven = simple([best(2, 101)], { weights: { biology: 105, physics: 105 } });
    expect(countScore(uneven, [grade("biology", "3"), grade("physics", "4")])!.total).toBe(742);
    // 1 x 0.05 x 0.1 = 0.005
    expect(countScore(simple([best(1, 5)], { points: { "3": 100 }, weights: { biology: 10 } }), [grade("biology", "3")])!.total).toBe(1);
  });

  it("is missing when there are too few subjects, and never counts what the rule leaves out", () => {
    expect(countScore(simple([best(2)]), [grade("biology", "5")])).toBeNull();
    expect(countScore(simple([best(2)], { excluded: ["citizenship"] }), [grade("biology", "5"), grade("citizenship", "1")])).toBeNull();
    expect(countScore(simple([best(1)]), [{ subject: "appliedLearning", level: null, name: "Example" }])).toBeNull();
  });

  it("has a highest one, which nobody can pass", () => {
    expect(highestScore(rule)).toBe(4250);
    expect(highestScore(simple([{ count: 2, subjects: ["biology"], weight: 100 }]))).toBeNull();
    expect(compare({ requirements: [], scoreRule: null }, grades).score).toBeNull();
  });
});

describe("what a programme asks for", () => {
  it("is a level, with 5** above 5* above 5", () => {
    const need = (atLeast: "5" | "5*" | "5**") => isMet({ kind: "level", subject: "english", atLeast }, [grade("english", "5*")]);
    expect([need("5"), need("5*"), need("5**")]).toEqual([true, true, false]);
  });

  it("is that Citizenship was attained", () => {
    const attained = (level: Grade["level"]) => isMet({ kind: "attained" }, [grade("citizenship", level)]);
    expect([attained("1"), attained("U")]).toEqual([true, false]);
    expect(isMet({ kind: "attained" }, [])).toBe(false);
  });

  it("is some of these subjects, or any electives when none are named", () => {
    const own = [grade("english", "5"), grade("mathematics", "5"), grade("m1m2", "5"), grade("biology", "4"), grade("physics", "3")];
    const some = (count: number, subjects: Grade["subject"][]) => isMet({ kind: "oneOf", count, subjects, atLeast: "3" }, own);
    expect([some(2, []), some(3, []), some(1, ["biology", "chemistry"]), some(2, ["biology", "chemistry"]), some(1, ["m1m2"])]).toEqual([true, false, true, false, true]);
  });
});
