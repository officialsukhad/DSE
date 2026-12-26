import { expect, it } from "vitest";
import { clockDifference, secondsLeft, spokenMinutes } from "./clock";

it("follows the server's clock, however wrong the computer's is", () => {
  const received = Date.parse("2027-01-05T05:00:00.000Z");
  const difference = clockDifference("2027-01-05T02:00:00.000Z", received);
  expect(secondsLeft("2027-01-05T02:45:00.000Z", difference, received)).toBe(2700);
  expect(secondsLeft("2027-01-05T02:45:00.000Z", difference, received + 60_500)).toBe(2640);
  expect(secondsLeft("2027-01-05T02:45:00.000Z", difference, received + 9_999_999)).toBe(0);
});
it("speaks of 10, 5 and 1 minutes, once they are reached during the test", () => {
  expect([700, 600, 301, 300, 61, 60, 0].map((seconds) => spokenMinutes(seconds, 2700))).toEqual([null, 10, 10, 5, 5, 1, null]);
  expect(spokenMinutes(280, 290)).toBeNull();
  expect(spokenMinutes(null, 0)).toBeNull();
});
