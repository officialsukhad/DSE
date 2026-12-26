import { describe, expect, it } from "vitest";
import { comparedQuery, readCompared } from "./compared";
import { centsOf, changeFilters, dollarsOf, filtersQuery, readFilters } from "./course-filters";
import { shownPrice } from "./format";
import { isWorthSearching } from "./use-typed-search";

const read = (query: string) => readFilters(new URLSearchParams(query));

describe("filters in an address", () => {
  it("are read back as they were written, always in the same order", () => {
    const query = filtersQuery({ sort: "priceLowest", q: "代數 & more", subject: "mathematics-m1" });
    expect(query).toBe(`?${new URLSearchParams({ q: "代數 & more", subject: "mathematics-m1", sort: "priceLowest" })}`);
    expect(read(query)).toEqual({ q: "代數 & more", subject: "mathematics-m1", sort: "priceLowest" });
  });

  it.each(["", "sort=newest", "subject=Maths!", "form=s9", "examYear=soon", "minCents=-1", `q=${"a".repeat(101)}`, "other=1"])(
    "%s means no filter",
    (query) => expect(read(query)).toEqual({}),
  );

  it("go away when emptied", () => {
    expect(changeFilters({ q: "a", tutor: "b-c" }, { q: "" })).toEqual({ tutor: "b-c" });
    expect(filtersQuery({})).toBe("");
  });
});

it.each([
  ["480", "48000"],
  [" 1 ", "100"],
  ["100000", "10000000"],
  ["100001", null],
  ["4.5", null],
  ["-3", null],
  ["ten", null],
])("%s typed dollars are %s cents", (dollars, cents) => {
  expect(centsOf(dollars)).toBe(cents);
  if (cents) expect(dollarsOf(cents)).toBe(dollars.trim());
});

it("shows cents only when there are some", () => {
  expect(shownPrice("en", { amountCents: 63_000, currency: "HKD" })).toBe("HK$630");
  expect(shownPrice("zh-HK", { amountCents: 48_050, currency: "HKD" })).toBe("HK$480.50");
});

it("compares at most three different courses", () => {
  expect(readCompared("one,two,one,../up,three,four")).toEqual(["one", "two", "three"]);
  expect(readCompared(new URLSearchParams(comparedQuery(["one", "two"])).get("courses"))).toEqual(["one", "two"]);
  expect(readCompared(null)).toEqual([]);
});

it.each([["a", false], ["ab", true], ["數", true], ["", false], ["😀", false]])("searching for %j is %s", (text, expected) => {
  expect(isWorthSearching(text)).toBe(expected);
});
