import { describe, expect, it } from "vitest";
import { spanBefore, spanNamed, spanOf } from "./periods";

describe("weeks and months", () => {
  it("start on Monday, and belong to the year of their Thursday", () => {
    expect(spanOf("week", "2027-01-20")).toEqual({ key: "2027-W03", from: "2027-01-18", to: "2027-01-24" });
    expect(spanOf("week", "2027-01-03")).toEqual({ key: "2026-W53", from: "2026-12-28", to: "2027-01-03" });
    expect(spanOf("week", "2024-12-30").key).toBe("2025-W01");
  });

  it("end on the last day of the month", () => {
    expect([spanOf("month", "2027-02-10").to, spanOf("month", "2028-02-29").to, spanOf("month", "2027-12-31").to]).toEqual(["2027-02-28", "2028-02-29", "2027-12-31"]);
  });

  it("are found again by their key, and a wrong key finds none", () => {
    for (const key of ["2027-W03", "2026-W53", "2025-W01", "2027-02"]) expect(spanNamed(key)?.key).toBe(key);
    for (const key of ["2027-W53", "2027-W00", "2027-13", "2027-00", "x"]) expect(spanNamed(key)).toBeNull();
  });

  it("know the one before", () => {
    expect([spanBefore(spanNamed("2027-W01")!).key, spanBefore(spanNamed("2027-01")!).key]).toEqual(["2026-W53", "2026-12"]);
  });
});
