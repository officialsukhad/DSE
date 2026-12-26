import { describe, expect, it } from "vitest";
import { destinationPaths } from "../../components/icons/destination-paths";
import { en } from "./en";
import { zhHK } from "./zh-HK";

function flatten(value: object, prefix = ""): [string, string][] {
  return Object.entries(value).flatMap(([key, entry]): [string, string][] =>
    typeof entry === "string" ? [[prefix + key, entry]] : flatten(entry, `${prefix}${key}.`),
  );
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]).sort();

const english = new Map(flatten(en));
const chinese = new Map(flatten(zhHK));
/** Names, and a pattern that holds only placeholders. */
const sameInBothLanguages = ["brand.name", "locale.en", "locale.zhHK", "publishing.inLanguage"];

describe("wording", () => {
  it("has the same keys in both languages", () => {
    expect([...chinese.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it.each([...english.keys()])("%s is translated with matching placeholders", (key) => {
    const source = english.get(key) ?? "";
    const translation = chinese.get(key) ?? "";
    expect(source.trim()).not.toBe("");
    expect(placeholders(translation)).toEqual(placeholders(source));
    if (!sameInBothLanguages.includes(key)) expect(translation).toMatch(/\p{Script=Han}/u);
  });

  it("has wording for errors that arrive without a wait time or request ID", () => {
    for (const { error } of [en, zhHK]) {
      expect(placeholders(error.rateLimited.messageWithoutSeconds)).toEqual([]);
      expect(placeholders(error.internal.messageWithoutRequestId)).toEqual([]);
    }
  });

  it("names every destination", () => {
    expect(Object.keys(en.nav)).toEqual(expect.arrayContaining(Object.keys(destinationPaths)));
  });
});
