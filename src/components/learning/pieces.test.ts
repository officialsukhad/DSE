import { describe, expect, it } from "vitest";
import { piecesOf } from "./pieces";

describe("the pieces of a text", () => {
  it("finds each formula between its marks", () => {
    expect(piecesOf("Let \\( x^2 = 9 \\), and \\(x > 0\\).")).toEqual([
      { kind: "words", text: "Let " },
      { kind: "formula", text: "x^2 = 9" },
      { kind: "words", text: ", and " },
      { kind: "formula", text: "x > 0" },
      { kind: "words", text: "." },
    ]);
  });
  it("leaves everything else as it was typed", () => {
    for (const text of ["(a) f(x) costs $5 or $6", "an open \\( mark", "<b>bold</b>", "\\)\\("]) expect(piecesOf(text)).toEqual([{ kind: "words", text }]);
    expect(piecesOf("")).toEqual([]);
  });
});
