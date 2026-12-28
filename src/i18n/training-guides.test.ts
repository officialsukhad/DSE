import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { en } from "./messages/en";
import { zhHK } from "./messages/zh-HK";

const textsOf = (words: object): string[] => Object.values(words).flatMap((one) => (typeof one === "string" ? [one] : textsOf(one as object)));
/** Bold words that are not on the site. They start a step, and end with a full stop or a colon. */
const isOfGuide = (text: string) => /[.:。：]$/.test(text);

test.each([
  ["en", en, ["Every morning", "Never", "Never promise", "Questions in a lesson", "The site asks who you are again", "\"This was changed somewhere else\"", "Who is it?"]],
  ["zh-HK", zhHK, ["每天早上", "切勿", "切勿承諾", "課堂提問"]],
] as const)("the %s guide for staff names what is on the site", (locale, words, others) => {
  const guide = readFileSync(`docs/training/staff-guide.${locale}.md`, "utf8");
  const bold = [...guide.matchAll(/\*\*(.+?)\*\*/g)].map(([, text]) => text!);
  const onSite = new Set(textsOf(words));
  expect(bold.length).toBeGreaterThan(80);
  expect(bold.filter((text) => !isOfGuide(text) && !onSite.has(text) && !(others as readonly string[]).includes(text))).toEqual([]);
});
