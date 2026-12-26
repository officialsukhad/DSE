import { expect, it } from "vitest";
import { centsOf, dollarsOf, shownCents } from "./money";

it.each([
  ["480.50", 48_050],
  ["0.01", 1],
  [" 567 ", 56_700],
  // As floating point these are a little less than a whole cent.
  ["1.15", 115],
  ["4.35", 435],
  ["", null],
  ["-5", null],
  ["1,000", null],
  ["1.005", null],
  ["1e3", null],
])("reads %j as cents", (text, cents) => {
  expect(centsOf(text)).toBe(cents);
});

it("writes an amount as it is typed", () => {
  expect([dollarsOf(56_700), dollarsOf(48_050), dollarsOf(5)]).toEqual(["567", "480.50", "0.05"]);
});

it("shows money that went out", () => {
  expect(shownCents("en", -56_700)).toBe("-HK$567");
});
