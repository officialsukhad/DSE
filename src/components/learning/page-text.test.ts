import { describe, expect, it } from "vitest";
import { areasIn, findWords } from "./page-text";
import { cleanWords } from "./words";

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, right: left + width, bottom: top + height, width, height }) as DOMRect;

describe("searching a page", () => {
  it("finds words over a line break, in any case and width", () => {
    expect(findWords("The made-up\nisland. MADE-UP island", "made-up island")).toEqual([[4, 18], [20, 34]]);
    expect(findWords("求根公式ＡＢＣ", "公式abc")).toEqual([[2, 7]]);
    expect(findWords("𠮷野家", "𠮷")).toEqual([[0, 2]]);
  });
  it("finds nothing for spaces", () => expect(findWords("a b", "  ")).toEqual([]));
});

describe("the rectangles of a highlight", () => {
  it("are parts of the page, one for each line", () => {
    const page = box(100, 100, 1000, 2000);
    expect(areasIn(page, [box(200, 300, 100, 20), box(302, 301, 98, 20), box(200, 340, 50, 20), box(200, 340, 0, 20)])).toEqual([
      { x: 0.1, y: 0.1, width: 0.2, height: 0.0105 },
      { x: 0.1, y: 0.12, width: 0.05, height: 0.01 },
    ]);
  });
  it("never leave the page", () => {
    expect(areasIn(box(0, 0, 100, 100), [box(-10, 50, 200, 10)])).toEqual([{ x: 0, y: 0.5, width: 1, height: 0.1 }]);
  });
});

it("typed words keep their lines, and lose what cannot be saved", () => {
  expect(cleanWords("  one\r\ntwo\tthree\u0000\u200d ")).toBe("one\ntwo three\u200d");
});
