import { describe, expect, it } from "vitest";
import { piecesOfPost } from "../../../src/components/community/post-text";

const links = (text: string) => piecesOfPost(text).flatMap(({ href }) => (href ? [href] : []));

describe("the text of a post", () => {
  it("keeps every character, whatever is in it", () => {
    for (const text of ["<b>bold</b> <script>alert(1)</script>", "See https://example.test/a, then (https://example.test/b).", "", "https://"]) {
      expect(piecesOfPost(text).map((piece) => piece.text).join("")).toBe(text);
    }
  });
  it("links https addresses only, without the punctuation after them", () => {
    expect(links("See https://example.test/a?b=1. And (https://example.test/b)!")).toEqual(["https://example.test/a?b=1", "https://example.test/b"]);
    expect(links("請看https://example.test/c。謝謝")).toEqual(["https://example.test/c"]);
    expect(links("http://example.test javascript:alert(1) data:text/html,x //example.test")).toEqual([]);
  });
  it("does not link an address that hides its site behind a name", () => {
    expect(links("https://bank.example.test@evil.test/ https://localhost/x")).toEqual([]);
  });
});
