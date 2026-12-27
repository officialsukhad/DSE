import { describe, expect, it } from "vitest";
import { questionContentSchema } from "../../../src/contracts/assessment";
import { exampleQuestion } from "../../support/learning-examples";
import type { Translate } from "../../../src/components/identity/failure-wording";
import { checkQuestion, missingIn, newQuestion, questionField, questionFormOf } from "../../../src/components/learning/question-form";

const { content } = exampleQuestion;
const t = Object.assign((key: string) => key, { has: () => true }) as unknown as Translate;
const namesOf = (checked: ReturnType<typeof checkQuestion>) => ("problems" in checked ? checked.problems.map(({ name }) => name) : []);

describe("the form of a question", () => {
  it("gives back what the server has", () => {
    expect(checkQuestion(questionFormOf(content), t)).toEqual({ content });
  });
  it("saves only the chosen languages", () => {
    const checked = checkQuestion({ ...questionFormOf(content), languages: ["zh-HK"] }, t);
    if (!("content" in checked)) throw new Error("It should be right.");
    expect(checked.content.stem.en).toBeNull();
    expect(checked.content.parts[0]!.prompt.en).toBeNull();
    expect(questionFormOf(checked.content).languages).toEqual(["zh-HK"]);
  });
  it("asks for the rights and the right answer, which nobody may guess", () => {
    const form = { ...newQuestion("en"), subject: content.subject, topic: "Lines" };
    expect(namesOf(checkQuestion(form, t))).toEqual(["rights.kind", "parts.0.correctIds"]);
    expect(namesOf(checkQuestion({ ...form, languages: [] }, t))).toEqual(["languages"]);
  });
  it("keeps the words of a question with one part in that part, as the server and the import do", () => {
    const words = { en: [{ kind: "text" as const, text: "Find 3." }], "zh-HK": [] };
    const form = { ...questionFormOf(content), languages: ["en" as const], stem: words, parts: [{ ...questionFormOf(content).parts[1]!, prompt: { en: [], "zh-HK": [] } }] };
    const checked = checkQuestion(form, t);
    if (!("content" in checked)) throw new Error("It should be right.");
    expect(checked.content.stem).toEqual({ en: [], "zh-HK": null });
    expect(checked.content.parts[0]!.prompt).toEqual({ en: words.en, "zh-HK": null });
    expect(questionFormOf(checked.content)).toMatchObject({ stem: words, parts: [{ prompt: { en: [], "zh-HK": [] } }] });
    expect(questionField(["content", "parts", "0", "prompt", "en"], form)).toBe("stem.en");
    const empty = { ...checked.content, parts: [{ ...checked.content.parts[0]!, prompt: { en: [], "zh-HK": null } }] };
    expect(missingIn(empty)).toEqual(["stem.en"]);
  });
  it("reads numbers as people type them", () => {
    const form = questionFormOf(content);
    const typed = (answer: string) => checkQuestion({ ...form, parts: form.parts.map((part) => ({ ...part, answer })) }, t);
    for (const [answer, value] of [["1,200", "1200"], ["１２", "12"], ["−3.5", "-3.5"]] as const) {
      const checked = typed(answer);
      expect("content" in checked && checked.content.parts[1]).toMatchObject({ answer: value });
    }
    expect(namesOf(typed("twelve"))).toEqual(["parts.1.answer"]);
    expect(namesOf(typed(""))).toEqual(["parts.1.answer"]);
  });
  it("finds the field of a problem inside a text", () => {
    expect(questionField(["content", "parts", "0", "options", "1", "content", "en", "0", "text"])).toBe("parts.0.options.1.content.en");
    expect(questionField(["stem", "zh-HK", "1", "alt"])).toBe("stem.zh-HK.1");
    expect(questionField(["parts", "2", "correctIds", "0"])).toBe("parts.2.correctIds");
  });
});

describe("what is missing before a question can be finished", () => {
  it("is nothing for a complete one", () => expect(missingIn(content)).toEqual([]));
  it("names a text that only one of the languages has", () => {
    const [first, ...others] = content.parts;
    const half = { ...content, stem: { ...content.stem, "zh-HK": [] }, parts: [{ ...first!, explanation: { ...first!.explanation, en: [] } }, ...others] };
    expect(missingIn(half)).toEqual(["parts.0.explanation.en", "stem.zh-HK"]);
  });
  it("names every empty text in a language that was started", () => {
    const half = questionContentSchema.parse({
      ...content,
      rights: { kind: "licensed", note: "" },
      stem: { en: [], "zh-HK": null },
      parts: content.parts.map((part) => ({ ...part, prompt: { en: [], "zh-HK": null } })),
    });
    expect(missingIn(half)).toEqual(["rights.note", "parts.0.prompt.en", "parts.1.prompt.en", "parts.2.prompt.en"]);
  });
});
