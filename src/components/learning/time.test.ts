import { describe, expect, it } from "vitest";
import { secondsOf, shownTime } from "./time";

describe("a place in a video", () => {
  it.each([
    [0, "0:00"],
    [65.9, "1:05"],
    [3600, "1:00:00"],
    [3725, "1:02:05"],
  ])("shows %s seconds as %s", (seconds, text) => {
    expect(shownTime(seconds)).toBe(text);
    expect(secondsOf(text)).toBe(Math.floor(seconds));
  });

  it("reads long videos in minutes too, and refuses what is no time", () => {
    expect(secondsOf(" 90:00 ")).toBe(5400);
    for (const wrong of ["", "5", "1:5", "1:60", "1:75:00", "-1:00", "a:bc"]) expect(secondsOf(wrong)).toBeNull();
  });
});
