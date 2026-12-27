import { describe, expect, it } from "vitest";
import { shownHundredths, typedHundredths } from "./score";

describe("scores in whole hundredths", () => {
  it("shows them without needless zeros", () => {
    expect([2205, 150, 850, 100, 0, 1000].map(shownHundredths)).toEqual(["22.05", "1.5", "8.5", "1", "0", "10"]);
  });
  it("reads what is typed without rounding", () => {
    expect(["1.5", " 8.5 ", "0.2", "22.05", "1.15"].map(typedHundredths)).toEqual([150, 850, 20, 2205, 115]);
    expect(["", "1.255", "-1", "a", "1,5"].map(typedHundredths)).toEqual([null, null, null, null, null]);
  });
});
