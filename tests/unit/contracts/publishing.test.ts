import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  batchSchema,
  catalogueOptionsSchema,
  courseDetailSchema,
  courseQuerySchema,
  courseSummarySchema,
  priceSchema,
  searchQuerySchema,
  slugSchema,
  textBlockSchema,
} from "../../../src/contracts/catalogue";
import {
  contentActionRequestSchema,
  contentDraftSchemas,
  contentItemSchema,
  contentKinds,
  contentListSchema,
  contentOrderRequestSchema,
  contentReadySchemas,
  courseActionRequestSchema,
  courseDraftSchema,
  courseReadySchema,
  createCourseRequestSchema,
  managedCourseSchema,
} from "../../../src/contracts/publishing";
import { articleSchema, faqSchema, publicPageSchema, reviewSchema, tutorSchema } from "../../../src/contracts/site-content";
import { locales } from "../../../src/i18n/locales";
import * as examples from "../../support/catalogue-examples";

const { algebraDraft, contentDrafts, emptyDraft, exampleIds } = examples;
const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe("the shared examples", () => {
  it.each(locales)("are valid replies in %s, and are not changed by checking them", (locale) => {
    const replies = [
      [courseDetailSchema, examples.exampleCourseDetail(locale)],
      [catalogueOptionsSchema, examples.exampleOptions(locale)],
      [batchSchema, examples.exampleBatch(locale)],
      [publicPageSchema, examples.examplePage(locale)],
      [articleSchema, examples.exampleArticle(locale)],
      [faqSchema, examples.exampleFaq(locale)],
      [tutorSchema, examples.exampleTutor(locale)],
      [reviewSchema, examples.exampleReview(locale)],
      ...examples.exampleCourses(locale).map((course) => [courseSummarySchema, course] as const),
    ] as const;
    for (const [schema, reply] of replies) expect(schema.parse(reply)).toEqual(reply);
  });

  it("can be published", () => {
    expect(courseReadySchema.parse(algebraDraft)).toEqual(algebraDraft);
    for (const kind of contentKinds) expect(contentReadySchemas[kind].parse(contentDrafts[kind])).toEqual(contentDrafts[kind]);
  });

  it("are never imported by the app", () => {
    const importers = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && readFileSync(join("src", file), "utf8").includes("catalogue-examples"),
    );
    expect(importers).toEqual([]);
  });
});

describe("a course draft", () => {
  it("may be unfinished, and then cannot be submitted", () => {
    expect(accepts(courseDraftSchema, emptyDraft)).toBe(true);
    expect(accepts(courseReadySchema, emptyDraft)).toBe(false);
  });

  it.each([
    ["one language missing", { title: { en: "Only English", "zh-HK": "" } }, "title.zh-HK"],
    ["no price", { price: null }, "price"],
    ["no modules", { modules: [] }, "modules"],
    ["a bundle without courses", { type: "bundle" }, "bundledCourses"],
    ["courses in something that is not a bundle", { bundledCourses: [exampleIds.cells, exampleIds.essay] }, "bundledCourses"],
  ])("cannot be submitted with %s", (_, change, path) => {
    const result = courseReadySchema.safeParse({ ...algebraDraft, ...change });
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([path]);
  });

  it("accepts a bundle with no modules of its own", () => {
    expect(accepts(courseReadySchema, { ...algebraDraft, type: "bundle", modules: [], bundledCourses: [exampleIds.cells, exampleIds.essay] })).toBe(true);
  });

  it("refuses the same identifier twice, even in different modules", () => {
    const [first, second] = algebraDraft.modules;
    const lessons = first?.lessons.slice(0, 1);
    expect(accepts(courseDraftSchema, { ...algebraDraft, modules: [first, { ...second, lessons }] })).toBe(false);
  });

  it.each([
    ["a state", { state: "published" }],
    ["an owner", { ownerId: "someone" }],
    ["an uploaded picture", { artwork: "https://example.invalid/picture.png" }],
  ])("refuses %s chosen by the sender", (_, change) => {
    expect(accepts(courseDraftSchema, { ...algebraDraft, ...change })).toBe(false);
  });

  it("needs a title in either language to be created", () => {
    const course = { type: "digitalNotes", subject: "history" };
    expect(accepts(createCourseRequestSchema, { ...course, title: { en: "", "zh-HK": "歷史" } })).toBe(true);
    expect(accepts(createCourseRequestSchema, { ...course, title: { en: " ", "zh-HK": "" } })).toBe(false);
  });
});

describe("a price", () => {
  it.each([0, -100, 99, 480.5])("is never %s cents", (amountCents) => {
    expect(accepts(priceSchema, { amountCents, currency: "HKD" })).toBe(false);
  });
});

describe("text", () => {
  it.each(["/en/courses", "https://example.invalid/page"])("may link to %s", (href) => {
    expect(accepts(textBlockSchema, { kind: "link", text: "Link", href })).toBe(true);
  });

  it.each(["javascript:alert(1)", "//example.invalid", "/\\example.invalid", "http://example.invalid", "data:text/html,x", "courses"])(
    "may not link to %s",
    (href) => {
      expect(accepts(textBlockSchema, { kind: "link", text: "Link", href })).toBe(false);
    },
  );
});

describe("text that Postgres cannot store", () => {
  const broken = ["a\0b", "a\u001fb", "a\ud800b", "\udc00"];

  it.each(broken)("is refused everywhere: %j", (text) => {
    expect(accepts(courseQuerySchema, { locale: "en", q: text })).toBe(false);
    expect(accepts(textBlockSchema, { kind: "paragraph", text })).toBe(false);
    expect(accepts(textBlockSchema, { kind: "link", text: "Link", href: `/en/${text}` })).toBe(false);
    expect(accepts(textBlockSchema, { kind: "link", text: "Link", href: `https://example.invalid/${text}` })).toBe(false);
    expect(accepts(courseDraftSchema, { ...algebraDraft, title: { en: text, "zh-HK": "" } })).toBe(false);
    expect(accepts(courseDraftSchema, { ...algebraDraft, tutors: [text] })).toBe(false);
    expect(accepts(courseActionRequestSchema, { action: "return", version: 1, note: text })).toBe(false);
  });

  it("does not include rare characters, or line breaks in a reason", () => {
    expect(accepts(courseQuerySchema, { locale: "en", q: "𠮷 😀" })).toBe(true);
    expect(accepts(courseActionRequestSchema, { action: "return", version: 1, note: "One 😀\nTwo" })).toBe(true);
    expect(accepts(textBlockSchema, { kind: "paragraph", text: "One\nTwo" })).toBe(false);
  });
});

describe("public requests", () => {
  it("read filters from an address", () => {
    expect(courseQuerySchema.parse({ locale: "zh-HK", q: " 代數 ", examYear: "2027", maxCents: "50000" })).toEqual({
      locale: "zh-HK",
      q: "代數",
      examYear: 2027,
      maxCents: 50_000,
      sort: "newest",
      limit: 20,
    });
  });

  it.each([{ sort: "title; drop table" }, { limit: "101" }, { subject: "Maths!" }, { minCents: "10000001" }, { locale: "fr" }])("refuse %j", (change) => {
    expect(accepts(courseQuerySchema, { locale: "en", ...change })).toBe(false);
  });

  it("need words to search for", () => {
    expect(accepts(searchQuerySchema, { locale: "en" })).toBe(false);
    expect(accepts(searchQuerySchema, { locale: "en", q: " " })).toBe(false);
  });

  it.each(["ab", "Two-Words", "a--b", "-ab", "中文課程", "../admin"])("refuse %s as an address", (slug) => {
    expect(accepts(slugSchema, slug)).toBe(false);
  });

  it("never carry a reviewer's permission note or a lesson's address", () => {
    const { permission } = contentDrafts.reviews;
    expect(accepts(reviewSchema, { ...examples.exampleReview("en"), permission })).toBe(false);
    const detail = examples.exampleCourseDetail("en");
    const modules = detail.modules.map((module) => ({
      ...module,
      lessons: module.lessons.map((lesson) => ({ ...lesson, videoUrl: "https://example.invalid" })),
    }));
    expect(accepts(courseDetailSchema, { ...detail, modules })).toBe(false);
  });
});

describe("actions", () => {
  it.each([
    [{ action: "approve" }, true],
    [{ action: "publish", publishAt: null }, true],
    [{ action: "publish", publishAt: "2027-01-01T00:00:00Z" }, true],
    [{ action: "publish" }, false],
    [{ action: "return" }, false],
    [{ action: "return", note: " " }, false],
    [{ action: "withdraw", note: "Wrong price" }, true],
    [{ action: "withdraw" }, false],
    [{ action: "delete" }, false],
  ])("on a course: %j is %s", (request, expected) => {
    expect(accepts(courseActionRequestSchema, { version: 1, ...request })).toBe(expected);
  });

  it("always say which version was seen", () => {
    expect(accepts(courseActionRequestSchema, { action: "approve" })).toBe(false);
    expect(accepts(contentActionRequestSchema, { action: "archive" })).toBe(false);
  });
});

describe("the state of a course", () => {
  const course = {
    id: examples.exampleIds.algebra,
    version: 7,
    working: { number: 2, state: "scheduled", publishAt: "2027-01-01T00:00:00Z" },
    live: { number: 1, state: "published", since: "2026-12-26T09:00:00Z" },
    archived: false,
    updatedAt: "2026-12-26T10:00:00Z",
    ownerName: "Test Tutor",
    content: algebraDraft,
    liveContent: algebraDraft,
    slugFixed: true,
    missingCourses: [],
    canEdit: false,
    actions: ["withdraw"],
    history: [{ at: "2026-12-26T10:00:00Z", action: "publish", number: 2, byName: "Test Admin", note: null }],
  };

  it("keeps the live version while a newer one waits", () => {
    expect(accepts(managedCourseSchema, course)).toBe(true);
  });

  it.each([
    ["scheduled without a time", { number: 2, state: "scheduled", publishAt: null }],
    ["a draft with a time", { number: 2, state: "draft", publishAt: "2027-01-01T00:00:00Z" }],
  ])("is never %s", (_, working) => {
    expect(accepts(managedCourseSchema, { ...course, working })).toBe(false);
  });
});

describe("site content", () => {
  const status = { id: exampleIds.faq, version: 1, live: null, archived: false, updatedAt: "2026-12-26T09:00:00Z", canEdit: true, actions: [] };
  const item = { ...status, slugFixed: false };

  it.each(contentKinds)("%s can be saved as a draft and never waits for approval", (kind) => {
    const schema = contentItemSchema(kind);
    const working = { number: 1, state: "draft", publishAt: null };
    expect(accepts(schema, { ...item, working, content: contentDrafts[kind] })).toBe(true);
    expect(accepts(schema, { ...item, working: { ...working, state: "inReview" }, content: contentDrafts[kind] })).toBe(false);
  });

  it("can be saved unfinished, and then not published", () => {
    const article = { ...contentDrafts.articles, slug: null, title: { en: "", "zh-HK": "" } };
    expect(accepts(contentDraftSchemas.articles, article)).toBe(true);
    expect(accepts(contentReadySchemas.articles, article)).toBe(false);
    const review = { ...contentDrafts.reviews, permission: "" };
    expect(accepts(contentDraftSchemas.reviews, review)).toBe(true);
    expect(accepts(contentReadySchemas.reviews, review)).toBe(false);
  });

  it("is listed without its text", () => {
    const listed = { ...status, working: null, title: contentDrafts.articles.title, pageKey: null };
    expect(accepts(contentListSchema, { items: [listed], nextCursor: null })).toBe(true);
    expect(accepts(contentListSchema, { items: [{ ...listed, content: contentDrafts.articles }], nextCursor: null })).toBe(false);
  });

  it("changes order only for the same items, and says which order was seen", () => {
    const { faq, review, tutor } = exampleIds;
    expect(accepts(contentOrderRequestSchema, { from: [faq, review], to: [review, faq] })).toBe(true);
    for (const to of [[faq], [faq, faq], [faq, tutor]]) {
      expect(accepts(contentOrderRequestSchema, { from: [faq, review], to })).toBe(false);
    }
    expect(accepts(contentOrderRequestSchema, { to: [review, faq] })).toBe(false);
  });
});
