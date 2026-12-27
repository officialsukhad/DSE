import { expect, it } from "vitest";
import { importColumns } from "../../contracts/assessment";
import { exampleCsv, reportCsv } from "./csv";

it("writes cells that no spreadsheet runs", () => {
  expect(reportCsv(["Line", "Problem"], [["2", '=1+1, "now"'], ["3", "@home"]])).toBe(`Line,Problem\r\n2,"'=1+1, ""now"""\r\n3,'@home\r\n`);
});
it("has an example with the agreed columns", () => {
  expect(exampleCsv.split("\r\n")[0]).toBe(importColumns.join(","));
});
