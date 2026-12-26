import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { courseDraftSchema } from "../../../src/contracts/publishing";
import { en } from "../../../src/i18n/messages/en";
import { algebraDraft, contentDrafts, emptyDraft } from "../../support/catalogue-examples";
import type { Translate } from "../../../src/components/identity/failure-wording";
import { blocksOf, textOf } from "../../../src/components/publishing/block-text";
import { checkContent, missingFromContent } from "../../../src/components/publishing/content-draft";
import { checkCourse, missingFromCourse, refusedCourse, tabOfField } from "../../../src/components/publishing/course-draft";
import { formOf, momentOf, momentText } from "../../../src/components/publishing/form-values";
import { moved } from "../../../src/components/publishing/ordered-list";

const t = createTranslator({ locale: "en", messages: en }) as unknown as Translate;
const algebraForm = formOf(algebraDraft);
const problemsIn = (change: object) => {
  const checked = checkCourse(t, { ...algebraForm, ...change });
  return "problems" in checked ? checked.problems : [];
};

describe("longer text", () => {
  it("is typed as lines and comes back the same", () => {
    const text = "# Who it is for\n\nMade-up students.\n\n- One\n- Two\n\n[See the courses](/en/courses)";
    expect(blocksOf(text)).toEqual([
      { kind: "heading", text: "Who it is for" },
      { kind: "paragraph", text: "Made-up students." },
      { kind: "list", items: ["One", "Two"] },
      { kind: "link", text: "See the courses", href: "/en/courses" },
    ]);
    expect(textOf(blocksOf(text))).toBe(text);
  });

  it.each(["#1 in Hong Kong", "-5 degrees", "[a] (b)", "<b>x</b>"])("keeps %j as it is", (text) => {
    expect(blocksOf(text)).toEqual([{ kind: "paragraph", text }]);
  });

  it("starts another list after an empty line, and ignores empty marks", () => {
    expect(blocksOf("- a\n\n- b\r\n\t\n")).toEqual([
      { kind: "list", items: ["a"] },
      { kind: "list", items: ["b"] },
    ]);
  });
});

it("every example draft survives being edited", () => {
  for (const draft of [algebraDraft, emptyDraft]) expect(checkCourse(t, formOf(draft))).toEqual({ content: courseDraftSchema.parse(draft) });
  for (const kind of ["pages", "articles", "faqs", "tutors", "batches", "reviews"] as const) {
    const checked = checkContent(t, kind, formOf(contentDrafts[kind]));
    // The same moment, written with milliseconds.
    expect(JSON.parse(JSON.stringify(checked).replaceAll(".000Z", "Z"))).toEqual({ content: contentDrafts[kind] });
    expect(missingFromContent(t, kind, contentDrafts[kind])).toEqual([]);
  }
});

it("dates are Hong Kong time wherever the person is", () => {
  expect(momentOf("2027-01-01T00:00")).toBe("2026-12-31T16:00:00.000Z");
  expect(momentText("2026-12-31T16:00:00Z")).toBe("2027-01-01T00:00");
  expect(momentOf("")).toBeNull();
  expect(momentText(null)).toBe("");
});

describe("problems", () => {
  it.each([
    [{ price: "free" }, "price", "Enter a value from 1 to 100000"],
    [{ price: "0" }, "price", "Enter a value from 1 to 100000"],
    [{ price: "10.999" }, "price", "Enter a value from 1 to 100000"],
    [{ accessDays: "1.5" }, "accessDays", "Enter a value from 1 to 1825"],
    [{ slug: "No Spaces" }, "slug", en.form.invalidFormat],
    [{ title: { en: "a".repeat(151), "zh-HK": "" } }, "title.en", "Enter no more than 150 characters"],
    [{ description: { en: "[x](javascript:alert)", "zh-HK": "" } }, "description.en", en.publishing.badLink],
    [{ description: { en: "a\n".repeat(101), "zh-HK": "" } }, "description.en", "This has too many paragraphs. The most is 100."],
  ])("%j", (change, name, message) => {
    expect(problemsIn(change)).toEqual([expect.objectContaining({ name, message })]);
  });

  it("name the place in words", () => {
    const [first] = problemsIn({
      modules: [{ ...algebraForm.modules[0]!, lessons: [{ ...algebraForm.modules[0]!.lessons[0]!, minutes: "601" }] }],
    });
    expect(first).toEqual({
      name: "modules.0.lessons.0.minutes",
      label: "Chapter 1, Lesson 1, Minutes",
      message: "Enter a value from 1 to 600",
    });
    expect(missingFromCourse(t, { ...algebraDraft, objectives: [{ en: "x", "zh-HK": "" }] })).toEqual([
      { name: "objectives.0.zh-HK", label: "Goal 1, Chinese", message: en.form.required },
    ]);
  });

  it("list what a new course still needs, each once", () => {
    const names = missingFromCourse(t, emptyDraft).map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(["slug", "title.en", "description.zh-HK", "forms", "price", "modules", "objectives"]));
  });

  it("a bundle needs two courses, and nothing else may keep any", () => {
    expect(missingFromCourse(t, { ...algebraDraft, type: "bundle" }).map(({ name }) => name)).toEqual(["bundledCourses"]);
    expect(checkCourse(t, { ...algebraForm, bundledCourses: ["00000000-0000-4000-8000-000000000101"] })).toMatchObject({
      content: { bundledCourses: [] },
    });
  });

  it("from the server lead to the same fields", () => {
    expect(
      refusedCourse(t, [
        { path: "content.slug", code: "ALREADY_USED" },
        { path: "modules", code: "ALREADY_USED" },
        { path: "description.en.0.text", code: "REQUIRED" },
      ]),
    ).toMatchObject([
      { name: "slug", message: en.publishing.addressUsed },
      { name: "modules", message: en.courseEditor.identifierUsed },
      { name: "description.en" },
    ]);
  });

  it.each([["slug", "basics"], ["objectives.0.en", "text"], ["modules.1.title.en", "outline"], ["faqs.0.answer.en", "questions"]])(
    "%s is under %s",
    (name, tab) => expect(tabOfField(name)).toBe(tab),
  );
});

it("a page needs its text, except the two parts of the home page", () => {
  const page = { ...contentDrafts.pages, body: { en: [], "zh-HK": [] } };
  expect(missingFromContent(t, "pages", page).map(({ name }) => name)).toEqual(["body.en", "body.zh-HK"]);
  expect(missingFromContent(t, "pages", { ...page, key: "home" })).toEqual([]);
});

it("moves one item and keeps the rest in order", () => {
  expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  expect(moved(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
});
