import { describe, expect, it } from "vitest";
import { compareWriting, countWriting, paragraphsOf, textOf } from "./writing";

const paragraph = (id: string, text: string) => ({ id, text });
const old = [paragraph("1", "One."), paragraph("2", "Two."), paragraph("3", "Three.")];
const cut = (text: string, before = old) => {
  let made = 0;
  return paragraphsOf(text, before, () => `new${++made}`);
};
const ids = (text: string, before = old) => cut(text, before).map(({ id }) => id);

describe("paragraphs", () => {
  it("stay as they are when nothing changes", () => {
    expect(cut(textOf(old))).toEqual(old);
    expect(cut("", [])).toEqual([]);
  });
  it("keep their identifier while they are edited", () => {
    expect(cut("One.\n\nTwo and more.\n\nThree.")).toEqual([old[0], paragraph("2", "Two and more."), old[2]]);
  });
  it("get a new identifier only where one is new", () => {
    expect(ids("One.\n\nNew.\n\nTwo.\n\nThree.")).toEqual(["1", "new1", "2", "3"]);
    expect(ids("Zero.\n\nOne.\n\nTwo.\n\nThree.")).toEqual(["new1", "1", "2", "3"]);
    expect(ids("One.\n\nThree.")).toEqual(["1", "3"]);
    expect(ids("One.\n\nTw\n\no.\n\nThree.")).toEqual(["1", "2", "new1", "3"]);
  });
  it("never use an identifier twice when a paragraph repeats", () => {
    const twice = [paragraph("1", "Same."), paragraph("2", "Same.")];
    expect(ids("Same.", twice)).toEqual(["1"]);
    expect(ids("Same.\n\nSame.\n\nSame.", twice)).toEqual(["1", "2", "new1"]);
  });
  it("are split at blank lines only, whatever a paste brings", () => {
    expect(cut("Dear Sam,\r\nHello.\r\n\u3000\r\n\r\nBye.\u0007", []).map(({ text }) => text)).toEqual(["Dear Sam,\nHello.", "Bye."]);
  });
});

describe("the length", () => {
  it("counts words in English", () => {
    expect(countWriting("It's a well-known fact, isn't it? 1,200 times.")).toMatchObject({ words: 8, characters: 0 });
    expect(countWriting("  \n ")).toEqual({ words: 0, characters: 0, withPunctuation: 0 });
  });
  it("counts characters in Chinese, with and without punctuation", () => {
    expect(countWriting("今天，我去了旅行。")).toEqual({ words: 0, characters: 7, withPunctuation: 9 });
    expect(countWriting("我用iPad寫字")).toMatchObject({ words: 1, characters: 4 });
  });
});

describe("two versions", () => {
  it("show what is the same, changed, added and removed", () => {
    const rows = compareWriting(old, [paragraph("1", "One."), paragraph("4", "New."), paragraph("3", "Three!")]);
    expect(rows.map(({ id, change }) => `${id} ${change}`)).toEqual(["1 same", "4 added", "2 removed", "3 changed"]);
    expect(rows[3]).toEqual({ id: "3", before: "Three.", after: "Three!", change: "changed" });
  });
  it("show every paragraph once when the order differs", () => {
    const rows = compareWriting(old, [old[2]!, old[0]!, old[1]!]);
    expect(rows.map(({ id }) => id)).toEqual(["3", "1", "2"]);
  });
});
