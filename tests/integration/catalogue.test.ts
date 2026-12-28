import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  catalogueOptionsSchema,
  subjectsResponseSchema,
  courseDetailSchema,
  coursesResponseSchema,
  maximumSaved,
  relatedCoursesResponseSchema,
  savedCoursesResponseSchema,
  searchResponseSchema,
  wishlistResponseSchema,
  type CourseSummary,
} from "../../src/contracts/catalogue";
import type { CourseDraft, ManagedCourse } from "../../src/contracts/publishing";
import { contentDrafts } from "../support/catalogue-examples";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { act, actOnItem, addItem, courseLike, draft, publishCourse, publishItem, read, refreshProof, refusal, save, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let [tutor, admin]: Staff[] = [];
let [learner, otherLearner]: Browser[] = [];
const visitor = new Browser();
const course: Record<string, ManagedCourse> = {};
let tutorId = "";

const price = (amountCents: number): CourseDraft["price"] => ({ amountCents, currency: "HKD" });

beforeAll(async () => {
  server = await startServer();
  tutor = await staffMember(server, "tutor@example.invalid", "tutor");
  admin = await staffMember(server, "admin@example.invalid", "admin");
  learner = await registerFully(server, "learner@example.invalid");
  otherLearner = await registerFully(server, "other-learner@example.invalid");
  tutorId = (await publishItem(admin, "tutors", { ...contentDrafts.tutors, name: { en: "Ada Example", "zh-HK": "陳示例" } })).id;
  const publish = async (name: string, changes: Partial<CourseDraft>) => {
    course[name] = await publishCourse(tutor!, admin!, courseLike(`example-${name}`, changes));
  };
  // Oldest first.
  await publish("essay", { subject: "chinese-language", type: "essayMarking", forms: ["s4", "privateCandidate"], examYear: null, price: price(120_000), title: { en: "Essay marking", "zh-HK": "作文批改" }, summary: { en: "One", "zh-HK": "一" }, examLanguage: "chinese" });
  await publish("cells", { subject: "biology", type: "crashCourse", forms: ["s5"], price: price(48_050), title: { en: "Cells in a week 100%", "zh-HK": "細胞速成班" }, summary: { en: "Two", "zh-HK": "二" }, teachingLanguage: "english", examYear: 2028 });
  await publish("algebra", { tutors: [tutorId], price: price(63_000), summary: { en: "Équations", "zh-HK": "高中代數與方程" } });
  await publish("geometry", { price: price(63_000), title: { en: "Geometry", "zh-HK": "幾何" }, summary: { en: "Four", "zh-HK": "四" }, forms: ["s4"] });
  await draft(tutor, courseLike("example-draft", { title: { en: "Hidden algebra", "zh-HK": "隱藏代數" }, subject: "physics", examYear: 2050 }));
  await publishCourse(tutor, admin, courseLike("example-scheduled", { title: { en: "Scheduled algebra", "zh-HK": "代數預告" } }), { publishAt: "2099-01-01T00:00:00Z" });
}, 120_000);
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const list = (query = "", locale = "en") => read(coursesResponseSchema, visitor, "GET /courses", undefined, { query: `?locale=${locale}${query}` });
const slugs = (items: readonly CourseSummary[]) => items.map(({ slug }) => slug.replace("example-", ""));
const found = async (query: string, locale?: string) => slugs((await list(query, locale)).items);
const detail = (slug: string, browser = visitor, locale = "en") => browser.send("GET /courses/[slug]", undefined, { parts: { slug }, query: `?locale=${locale}` });

describe("the list of courses", () => {
  it("has only public courses, newest first, in one language", async () => {
    expect(await found("")).toEqual(["geometry", "algebra", "cells", "essay"]);
    const [first] = (await list("&subject=chinese-language", "zh-HK")).items;
    expect(first).toMatchObject({ title: "作文批改", subject: { key: "chinese-language", name: "中國語文" }, lessonCount: 3, enrolment: "notOpenYet" });
    expect((await list("&tutor=example-tutor", "zh-HK")).items[0]!.tutors).toEqual([{ slug: "example-tutor", name: "陳示例" }]);
  });

  it.each([
    ["&subject=mathematics", ["geometry", "algebra"]],
    ["&type=crashCourse", ["cells"]],
    ["&form=s4", ["geometry", "essay"]],
    ["&examYear=2028", ["cells"]],
    ["&teachingLanguage=english", ["cells"]],
    ["&examLanguage=chinese", ["essay"]],
    ["&tutor=example-tutor", ["algebra"]],
    ["&minCents=48050&maxCents=63000", ["geometry", "algebra", "cells"]],
    ["&minCents=63001", ["essay"]],
    ["&subject=mathematics&form=s4", ["geometry"]],
    ["&subject=physics", []],
    ["&subject=astrology", []],
    ["&tutor=nobody-here", []],
  ])("filters by %s", async (query, expected) => {
    expect(await found(query)).toEqual(expected);
  });

  it("sorts by price, with ties always in the same order", async () => {
    const lowest = await found("&sort=priceLowest");
    expect([lowest[0], lowest[3]]).toEqual(["cells", "essay"]);
    expect(await found("&sort=priceHighest")).toEqual([...lowest].reverse());
  });

  it.each(["newest", "priceLowest", "priceHighest"])("sorted by %s, pages repeat and miss nothing while courses are added", async (sort) => {
    const all = await found(`&sort=${sort}`);
    const first = await list(`&sort=${sort}&limit=2`);
    const added = [];
    for (const amount of [100, 63_000, 9_000_000]) added.push(await publishCourse(tutor!, admin!, courseLike(`example-added-${randomUUID().slice(0, 8)}`, { price: price(amount) })));
    const seen = [...first.items];
    for (let cursor = first.nextCursor; cursor; ) {
      const next = await list(`&sort=${sort}&limit=2&cursor=${cursor}`);
      seen.push(...next.items);
      cursor = next.nextCursor;
    }
    expect(new Set(seen.map(({ id }) => id)).size).toBe(seen.length);
    expect(slugs(seen).filter((slug) => all.includes(slug))).toEqual(all);
    for (const item of added) await act(admin!, item, "withdraw");
  });

  it("refuses a cursor of another list, and keeps the place when the language changes", async () => {
    const { nextCursor } = await list("&limit=1");
    expect(await found(`&limit=1&cursor=${nextCursor}`, "zh-HK")).toEqual(["algebra"]);
    for (const query of ["&sort=priceLowest", "&subject=mathematics", "&q=a"]) {
      expect(await refusal(visitor.send("GET /courses", undefined, { query: `?locale=en${query}&cursor=${nextCursor}` }))).toBe("VALIDATION_FAILED, cursor INVALID_FORMAT");
    }
    const other = await visitor.send("GET /batches", undefined, { query: `?locale=en&cursor=${nextCursor}` });
    expect(await refusal(other)).toBe("VALIDATION_FAILED, cursor INVALID_FORMAT");
  });

  it("never fails on a cursor written by hand", async () => {
    for (const sort of ["newest", "priceLowest"]) {
      const { nextCursor } = await list(`&sort=${sort}&limit=1`);
      const [, id, mark] = JSON.parse(Buffer.from(nextCursor!, "base64url").toString()) as unknown[];
      for (const value of [-6e13, 0, 8.64e15, 0.5, 1e30, -1e15, "1", null]) {
        const cursor = Buffer.from(JSON.stringify([value, id, mark])).toString("base64url");
        const { status } = await visitor.send("GET /courses", undefined, { query: `?locale=en&sort=${sort}&limit=1&cursor=${cursor}` });
        expect(status, String(value)).toBe(Number.isInteger(value) && Math.abs(value as number) < 1e16 && value !== -1e15 ? 200 : 422);
      }
    }
  });

  it.each(["", "?locale=fr", "?locale=en&limit=101", "?locale=en&minCents=-1", "?locale=en&q=%00", "?locale=en&q=", "?locale=en&sort=popular"])(
    "refuses the query %s",
    async (query) => {
      expect(await refusal(visitor.send("GET /courses", undefined, { query }))).toMatch(/^VALIDATION_FAILED/);
    },
  );

  it("keeps a corrected course in its place", async () => {
    const before = await found("");
    const edited = await act(tutor!, await save(tutor!, course.essay!, { ...course.essay!.content, summary: { en: "Corrected", "zh-HK": "更正" } }), "submit");
    course.essay = await act(admin!, await act(admin!, edited, "approve"), "publish");
    expect(await found("")).toEqual(before);
  });

  it("asks the database the same number of questions for 1, 20 and 50 courses", async () => {
    await server.sql(`
      with source as (select content from app.course_versions where course_id = $1 order by number desc limit 1),
        added as (insert into app.courses (slug, first_public_at) select 'example-many-' || n, now() - interval '1 year' from generate_series(1, 60) n returning id, slug)
      insert into app.course_versions (course_id, number, state, public_from, editors, content)
        select added.id, 1, 'published', now() - interval '1 year', '{}', source.content || jsonb_build_object('slug', added.slug) from added, source
    `, [course.algebra!.id]);
    const spy = vi.spyOn(Client.prototype, "query");
    try {
      const counts = [];
      for (const limit of [1, 20, 50]) {
        spy.mockClear();
        expect((await list(`&limit=${limit}`)).items).toHaveLength(limit);
        counts.push(spy.mock.calls.length);
      }
      expect(new Set(counts).size).toBe(1);
      expect(counts[0]).toBeLessThanOrEqual(3);
    } finally {
      spy.mockRestore();
      await server.sql("delete from app.boards where course_id in (select id from app.courses where slug like 'example-many-%')");
      await server.sql("delete from app.course_versions where course_id in (select id from app.courses where slug like 'example-many-%')");
      await server.sql("delete from app.courses where slug like 'example-many-%'");
    }
  });
});

describe("search", () => {
  it.each([
    ["代數", ["algebra"]], // Inside a longer text, with no spaces.
    ["细胞", []], // Simplified Chinese is another word.
    ["細胞", ["cells"]],
    ["CELLS", ["cells"]],
    ["ｃｅｌｌｓ", ["cells"]], // Full-width letters.
    ["e\u0301quations", ["algebra"]], // An accent typed as its own character.
    ["week cells", ["cells"]], // Any order.
    ["cells　生物", ["cells"]], // Two languages, with a Chinese space.
    ["cells geometry", []],
    ["數學", ["geometry", "algebra"]], // The subject.
    ["陳示例", ["algebra"]], // The tutor.
    ["ada", ["algebra"]],
    ["100%", ["cells"]], // Nothing typed is a wildcard.
    ["%", ["cells"]],
    ["_", []],
    ["'; drop table app.courses; --", []],
  ])("finds %s in either language", async (typed, expected) => {
    for (const locale of ["en", "zh-HK"]) expect(await found(`&q=${encodeURIComponent(typed)}`, locale)).toEqual(expected);
  });

  it("finds a few of everything public, and nothing hidden", async () => {
    const article = { ...contentDrafts.articles, title: { en: "Unusual word", "zh-HK": "罕見詞語" } };
    const shown = await publishItem(admin!, "articles", article);
    await addItem(admin!, "articles", { ...article, slug: "hidden-article" });
    const faq = await publishItem(admin!, "faqs", { ...contentDrafts.faqs, question: { en: "An unusual question?", "zh-HK": "罕見問題？" } });
    const search = (typed: string, locale = "en") =>
      read(searchResponseSchema, visitor, "GET /search", undefined, { query: `?locale=${locale}&q=${encodeURIComponent(typed)}` });
    expect(await search("罕見")).toEqual({ courses: [], tutors: [], articles: [{ slug: "example-article", title: "Unusual word" }], faqs: [{ id: faq.id, question: "An unusual question?" }] });
    expect((await search("unusual", "zh-HK")).faqs[0]!.question).toBe("罕見問題？");
    expect(await search("示例")).toMatchObject({ courses: [{ slug: "example-algebra" }], tutors: [{ slug: "example-tutor", name: "Ada Example" }] });
    for (const hidden of ["Hidden algebra", "Scheduled algebra"]) expect((await search(hidden)).courses).toEqual([]);
    await actOnItem(admin!, "articles", shown, "withdraw");
    expect((await search("罕見")).articles).toEqual([]);
  });
});

describe("one course", () => {
  it("is not found when hidden, exactly like one that never existed", async () => {
    const withdrawn = await publishCourse(tutor!, admin!, courseLike("example-gone"));
    expect((await detail("example-gone")).status).toBe(200);
    await act(admin!, withdrawn, "withdraw");
    const bodies = [];
    for (const slug of ["example-draft", "example-scheduled", "example-gone", "never-existed", "Not%20an%20address"]) {
      for (const browser of [visitor, learner!, tutor!.browser]) {
        const response = await detail(slug, browser);
        expect(response.status).toBe(404);
        const { error } = (await response.json()) as { error: { requestId?: string } };
        delete error.requestId;
        bodies.push(JSON.stringify(error));
      }
      expect(await refusal(visitor.send("GET /courses/[slug]/related", undefined, { parts: { slug }, query: "?locale=en" }))).toBe("NOT_FOUND");
    }
    expect(new Set(bodies).size).toBe(1);
  });

  it("never holds learning content, an address of a lesson, or who wrote it", async () => {
    const response = await detail("example-algebra");
    const text = await response.text();
    const shown = courseDetailSchema.parse(JSON.parse(text));
    expect(Object.keys(shown.modules[0]!.lessons[0]!).sort()).toEqual(["id", "minutes", "title"]);
    for (const secret of [tutor!.id, admin!.id, tutor!.email, "Tai Man"]) expect(text).not.toContain(secret);
  });

  it("has no total while a lesson has no length", async () => {
    const content = courseLike("example-lengths");
    content.modules[0]!.lessons[0]!.minutes = null;
    const { id, version } = await publishCourse(tutor!, admin!, content);
    expect(courseDetailSchema.parse(await (await detail("example-lengths")).json()).totalMinutes).toBeNull();
    await act(admin!, { id, version }, "withdraw");
  });

  it("suggests the same subject first, then the same form, and never itself", async () => {
    const related = await read(relatedCoursesResponseSchema, visitor, "GET /courses/[slug]/related", undefined, { parts: { slug: "example-geometry" }, query: "?locale=en" });
    expect(slugs(related.items)).toEqual(["algebra", "essay"]);
  });
});

describe("the subjects of the site", () => {
  it("are all there, in their order, also without a course", async () => {
    const list = async (locale: string) => (await read(subjectsResponseSchema, visitor, "GET /subjects", undefined, { query: `?locale=${locale}` })).items;
    const known = await server.sql<{ key: string; name_en: string; name_zh: string }>("select key, name_en, name_zh from app.subjects where not hidden order by sort_order, key");
    expect(known.length).toBeGreaterThan(3);
    expect(await list("en")).toEqual(known.map(({ key, name_en: name }) => ({ key, name })));
    expect(await list("zh-HK")).toEqual(known.map(({ key, name_zh: name }) => ({ key, name })));
    expect(await refusal(visitor.send("GET /subjects"))).toMatch(/^VALIDATION_FAILED/u);
  });
});

describe("what the filters offer", () => {
  it("is only what a public course has", async () => {
    const options = () => read(catalogueOptionsSchema, visitor, "GET /catalogue/options", undefined, { query: "?locale=en" });
    expect(await options()).toEqual({
      subjects: [
        { key: "chinese-language", name: "Chinese Language", resultLevels: null },
        { key: "mathematics", name: "Mathematics", resultLevels: null },
        { key: "biology", name: "Biology", resultLevels: null },
      ],
      tutors: [{ slug: "example-tutor", name: "Ada Example" }],
      examYears: [2027, 2028],
    });
    await server.sql("update app.subjects set levels_reviewed = key = 'mathematics', hidden = key = 'biology'");
    const changed = await options();
    expect(changed.subjects.map(({ key }) => key)).toEqual(["chinese-language", "mathematics"]);
    expect(changed.subjects[1]!.resultLevels).toEqual(["5**", "5*", "5", "4", "3", "2", "1", "U"]);
    // Its published courses stay.
    expect(await found("&q=cells")).toEqual(["cells"]);
    await server.sql("update app.subjects set levels_reviewed = false, hidden = false");
  });
});

describe("a student's lists", () => {
  const put = (browser: Browser, id: string, list: "wishlist" | "waitlist" = "wishlist") => browser.send(`PUT /${list}/[id]`, undefined, { id });
  const remove = (browser: Browser, id: string, list: "wishlist" | "waitlist" = "wishlist") => browser.send(`DELETE /${list}/[id]`, undefined, { id });
  const saved = (browser: Browser) => read(savedCoursesResponseSchema, browser, "GET /saved-courses");
  const wishlist = (browser: Browser, query = "") => read(wishlistResponseSchema, browser, "GET /wishlist", undefined, { query: `?locale=en${query}` });
  beforeEach(() => server.sql("delete from app.saved_courses"));

  it("belong to one student, and repeating a request changes nothing", async () => {
    const [algebra, cells] = [course.algebra!.id, course.cells!.id];
    const replies = await Promise.all([put(learner!, algebra), put(learner!, algebra), put(learner!, algebra)]);
    expect(replies.map(({ status }) => status)).toEqual([204, 204, 204]);
    await put(learner!, cells);
    await put(learner!, cells, "waitlist");
    expect(await saved(learner!)).toEqual({ wishlist: [cells, algebra], waitlist: [cells] });
    expect(slugs((await wishlist(learner!)).items)).toEqual(["cells", "algebra"]);
    const page = await wishlist(learner!, "&limit=1");
    expect(slugs((await wishlist(learner!, `&limit=1&cursor=${page.nextCursor}`)).items)).toEqual(["algebra"]);

    expect(await saved(otherLearner!)).toEqual({ wishlist: [], waitlist: [] });
    expect((await wishlist(otherLearner!)).items).toEqual([]);
    expect((await remove(otherLearner!, algebra)).status).toBe(204);
    expect((await saved(learner!)).wishlist).toEqual([cells, algebra]);
    for (let n = 0; n < 2; n++) expect((await remove(learner!, algebra)).status).toBe(204);
    expect((await saved(learner!)).wishlist).toEqual([cells]);
  });

  it("leave out a hidden course until it returns, and refuse to add one", async () => {
    const extra = await publishCourse(tutor!, admin!, courseLike("example-saved"));
    await put(learner!, extra.id);
    const withdrawn = await act(admin!, extra, "withdraw");
    expect(await saved(learner!)).toEqual({ wishlist: [], waitlist: [] });
    expect((await wishlist(learner!)).items).toEqual([]);
    for (const id of [extra.id, randomUUID(), "not-an-id"]) {
      for (const list of ["wishlist", "waitlist"] as const) expect(await refusal(put(otherLearner!, id, list))).toBe("NOT_FOUND");
    }
    const back = await act(admin!, withdrawn, "publish");
    expect((await saved(learner!)).wishlist).toEqual([extra.id]);
    await act(admin!, back, "withdraw");
    expect((await remove(learner!, extra.id)).status).toBe(204);
  });

  it("are full at the limit, also when two requests arrive together", async () => {
    const person = await idOf(server, "learner@example.invalid");
    await server.sql(`with added as (insert into app.courses (slug) select 'example-full-' || n from generate_series(1, ${maximumSaved - 1}) n returning id)
      insert into app.saved_courses (person_id, list, course_id) select $1, 'wishlist', id from added`, [person]);
    const replies = await Promise.all([put(learner!, course.algebra!.id), put(learner!, course.cells!.id)]);
    expect(replies.map(({ status }) => status).sort()).toEqual([204, 403]);
    expect((await put(learner!, (await saved(learner!)).wishlist[0]!)).status).toBe(204);
    expect((await put(learner!, course.cells!.id, "waitlist")).status).toBe(204);
  });

  it("are only for a student", async () => {
    for (const [browser, code] of [[visitor, "UNAUTHENTICATED"], [tutor!.browser, "ACTION_FORBIDDEN"], [admin!.browser, "ACTION_FORBIDDEN"]] as const) {
      expect(await refusal(browser.send("GET /saved-courses"))).toBe(code);
      expect(await refusal(browser.send("GET /wishlist", undefined, { query: "?locale=en" }))).toBe(code);
      for (const list of ["wishlist", "waitlist"] as const) {
        expect(await refusal(put(browser, course.algebra!.id, list))).toBe(code);
        expect(await refusal(remove(browser, course.algebra!.id, list))).toBe(code);
      }
    }
  });
});
