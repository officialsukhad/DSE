import { expect, test } from "vitest";
import { limitText, limitTyped } from "./measured";

test("a limit is typed as people read it, and sent in the unit of the server", () => {
  expect(limitTyped("hundredthsOfPercent", "1.5")).toBe(150);
  expect(limitTyped("cents", "500")).toBe(50_000);
  expect(limitTyped("milliseconds", "500")).toBe(500);
  expect(limitTyped("milliseconds", "0.5")).toBeNull();
  expect(limitTyped("count", "many")).toBeNull();
  for (const [unit, limit] of [["hundredthsOfPercent", 150], ["cents", 50_050], ["minutes", 10]] as const) expect(limitTyped(unit, limitText(unit, limit))).toBe(limit);
});
