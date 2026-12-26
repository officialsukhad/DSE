import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  contentHistoryResponseSchema,
  contentItemSchema,
  contentKinds,
  contentListSchema,
  legalPageKeys,
  orderedKinds,
  type ContentDraft,
  type ContentKind,
} from "../../src/contracts/publishing";
import {
  articleSchema,
  articlesResponseSchema,
  faqsResponseSchema,
  publicPageSchema,
  publicPagesResponseSchema,
  reviewsResponseSchema,
  tutorsResponseSchema,
} from "../../src/contracts/site-content";
import { batchesResponseSchema, courseDetailSchema, coursesResponseSchema } from "../../src/contracts/catalogue";
import * as examples from "../support/catalogue-examples";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import {
  act,
  actOnItem,
  addItem,
  courseLike,
  publishCourse,
  publishItem,
  read,
  readItem,
  refreshProof,
  refusal,
  saveItem,
  sendItemAction,
  type Staff,
} from "./publishing-people";
import { staffMember } from "./staff-people";

const { contentDrafts } = examples;
let server: TestServer;
let [editor, otherEditor, admin, tutor]: Staff[] = [];
const visitor = new Browser();
let count = 0;
const slug = () => `made-up-item-${++count}`;
const publicly = { en: "?locale=en", "zh-HK": "?locale=zh-HK" };

beforeAll(async () => {
  server = await startServer();
  editor = await staffMember(server, "editor@example.invalid", "content");
  otherEditor = await staffMember(server, "other-editor@example.invalid", "content");
  admin = await staffMember(server, "admin@example.invalid", "admin");
  tutor = await staffMember(server, "tutor@example.invalid", "tutor");
}, 120_000);
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const list = (kind: ContentKind, query = "?limit=100", person = editor!) =>
  read(contentListSchema, person.browser, "GET /site-content/[kind]", undefined, { parts: { kind }, query });
const pageItem = async (key: string) => (await list("pages")).items.find((item) => item.pageKey === key)!;
const letTimePass = (id: string) =>
  server.sql("update app.content_versions set public_from = now() - interval '1 second' where item_id = $1 and public_from > now()", [id]);
const article = (changes: Partial<ContentDraft<"articles">> = {}) => ({ ...contentDrafts.articles, slug: slug(), ...changes });
const readArticle = (address: string | null) => visitor.send("GET /articles/[slug]", undefined, { parts: { slug: address! }, query: publicly.en });

describe("who may ask", () => {
  it("refuses everyone who does not work on content", async () => {
    const student = await registerFully(server, "student@example.invalid");
    const item = await addItem(editor!, "faqs", contentDrafts.faqs);
    for (const [browser, code] of [[visitor, "UNAUTHENTICATED"], [student, "FORBIDDEN"], [tutor!.browser, "FORBIDDEN"]] as const) {
      const parts = { kind: "faqs", id: item.id };
      expect(await refusal(browser.send("GET /site-content/[kind]", undefined, { parts }))).toBe(code);
      expect(await refusal(browser.send("POST /site-content/[kind]", { content: contentDrafts.faqs }, { parts }))).toBe(code);
      expect(await refusal(browser.send("GET /site-content/[kind]/[id]", undefined, { parts }))).toBe(code);
      expect(await refusal(browser.send("PUT /site-content/[kind]/[id]/draft", { version: 1, content: contentDrafts.faqs }, { parts }))).toBe(code);
      expect(await refusal(browser.send("POST /site-content/[kind]/[id]/actions", { action: "archive", version: 1 }, { parts }))).toBe(code);
      expect(await refusal(browser.send("GET /site-content/[kind]/[id]/history", undefined, { parts }))).toBe(code);
      expect(await refusal(browser.send("PUT /site-content/[kind]/order", { from: [], to: [] }, { parts }))).toBe(code);
    }
    expect(await refusal(editor!.browser.send("GET /site-content/[kind]", undefined, { parts: { kind: "secrets" } }))).toBe("NOT_FOUND");
    expect(await refusal(tutor!.browser.send("GET /site-content/[kind]", undefined, { parts: { kind: "secrets" } }))).toBe("FORBIDDEN");
  });

  it("finds an item only under its own kind", async () => {
    const { id, version } = await addItem(editor!, "faqs", contentDrafts.faqs);
    const parts = { kind: "articles", id };
    expect(await refusal(editor!.browser.send("GET /site-content/[kind]/[id]", undefined, { parts }))).toBe("NOT_FOUND");
    expect(await refusal(editor!.browser.send("PUT /site-content/[kind]/[id]/draft", { version, content: article() }, { parts }))).toBe("NOT_FOUND");
    expect(await refusal(sendItemAction(editor!, "articles", { id, version }, "publish"))).toBe("NOT_FOUND");
    expect(await refusal(sendItemAction(editor!, "faqs", { id: randomUUID(), version }, "publish"))).toBe("NOT_FOUND");
  });

  it("shows a tutor the published profiles, by their published names, and nothing else", async () => {
    const [shown, hidden] = [slug(), slug()];
    const item = await publishItem(editor!, "tutors", { ...contentDrafts.tutors, slug: shown });
    await saveItem(editor!, "tutors", item, { ...contentDrafts.tutors, slug: shown, name: { en: "Unpublished name", "zh-HK": "未公開" } });
    const draft = await addItem(editor!, "tutors", { ...contentDrafts.tutors, slug: hidden });
    const seen = await list("tutors", "?limit=100", tutor!);
    expect(seen.items).toEqual([expect.objectContaining({ id: item.id, working: null, title: contentDrafts.tutors.name, canEdit: false, actions: [] })]);
    for (const query of ["?working=draft", "?archived=true", "?live=withdrawn"]) expect((await list("tutors", query, tutor!)).items).toEqual([]);
    for (const { id } of [item, draft]) {
      expect(await refusal(tutor!.browser.send("GET /site-content/[kind]/[id]", undefined, { parts: { kind: "tutors", id } }))).toBe("FORBIDDEN");
    }
  });
});

describe("every kind", () => {
  const ready = (kind: ContentKind, courseId: string) => ({
    ...contentDrafts[kind],
    ...("slug" in contentDrafts[kind] ? { slug: slug() } : {}),
    ...("courseId" in contentDrafts[kind] ? { courseId } : {}),
  }) as ContentDraft<ContentKind>;

  it.each(contentKinds.filter((kind) => kind !== "pages"))("%s: is written, published, changed, withdrawn, restored and archived", async (kind) => {
    const course = await publishCourse(tutor!, admin!, courseLike(slug()));
    const content = ready(kind, course.id);
    const created = await addItem(editor!, kind, content);
    expect(created).toMatchObject({ version: 1, working: { number: 1, state: "draft" }, live: null, content, canEdit: true, slugFixed: false, actions: ["publish", "archive"] });
    const published = await actOnItem(otherEditor!, kind, created, "publish");
    expect(published).toMatchObject({ working: null, live: { number: 1, state: "published" }, actions: ["withdraw", "restore"], slugFixed: "slug" in content });
    const [audit] = await server.sql("select actor_id, action, record_id, record_key, record_number from app.audit_events order by id desc limit 1");
    expect(audit).toEqual({ actor_id: otherEditor!.id, action: "content.publish", record_id: created.id, record_key: kind, record_number: 1 });

    const field = "question" in content ? "question" : "name" in content ? "name" : "title" in content ? "title" : "displayName";
    const changed = { ...content, [field]: field === "displayName" ? "Changed" : { en: "Changed", "zh-HK": "已更改" } } as typeof content;
    const second = await actOnItem(editor!, kind, await saveItem(editor!, kind, published, changed), "publish");
    expect(second.live).toMatchObject({ number: 2, state: "published" });

    const history = await read(contentHistoryResponseSchema, editor!.browser, "GET /site-content/[kind]/[id]/history", undefined, { parts: { kind, id: created.id } });
    expect(history.items.map(({ number, byName }) => [number, byName])).toEqual([[2, "Tai Man Chan"], [1, "Tai Man Chan"]]);
    expect(history.items[0]!.title.en).toBe("Changed");
    const parts = { kind, id: created.id };
    const one = await read(contentHistoryResponseSchema, editor!.browser, "GET /site-content/[kind]/[id]/history", undefined, { parts, query: "?limit=1" });
    const rest = await read(contentHistoryResponseSchema, editor!.browser, "GET /site-content/[kind]/[id]/history", undefined, { parts, query: `?cursor=${one.nextCursor}` });
    expect(rest).toEqual({ items: [history.items[1]], nextCursor: null });

    // Restoring writes a draft, and publishes nothing.
    const restored = await actOnItem(editor!, kind, second, "restore", { number: 1 });
    expect(restored).toMatchObject({ working: { number: 3, state: "draft" }, live: { number: 2 }, content });
    expect(await refusal(sendItemAction(editor!, kind, restored, "restore", { number: 9 }))).toBe("NOT_FOUND");

    const withdrawn = await actOnItem(editor!, kind, restored, "withdraw");
    expect(withdrawn).toMatchObject({ working: { number: 3 }, live: { state: "withdrawn" }, actions: ["publish", "restore", "archive"] });
    const archived = await actOnItem(editor!, kind, withdrawn, "archive");
    expect(archived).toMatchObject({ archived: true, canEdit: false, actions: ["unarchive"] });
    expect(await refusal(sendItemAction(editor!, kind, archived, "publish"))).toBe("CONFLICT");
    expect(await refusal(editor!.browser.send("PUT /site-content/[kind]/[id]/draft", { version: archived.version, content }, { parts }))).toBe("CONFLICT");
    expect((await list(kind)).items.map(({ id }) => id)).not.toContain(created.id);
    expect((await list(kind, "?archived=true")).items.map(({ id }) => id)).toContain(created.id);
    await actOnItem(editor!, kind, archived, "unarchive");
  });

  it.each(contentKinds)("%s: needs both languages and every field to be published", async (kind) => {
    const missing: Record<ContentKind, [ContentDraft<ContentKind>, string]> = {
      pages: [{ ...contentDrafts.pages, title: { en: "Only English", "zh-HK": "" } }, "title.zh-HK REQUIRED"],
      articles: [article({ slug: null, body: { en: [], "zh-HK": contentDrafts.articles.body["zh-HK"] } }), "slug REQUIRED, body.en REQUIRED"],
      faqs: [{ ...contentDrafts.faqs, answer: { en: contentDrafts.faqs.answer.en, "zh-HK": [] } }, "answer.zh-HK REQUIRED"],
      tutors: [{ ...contentDrafts.tutors, slug: slug(), subjects: ["astrology"] }, "subjects.0 INVALID_FORMAT"],
      batches: [{ ...contentDrafts.batches, courseId: null, startsAt: null, places: null }, "courseId REQUIRED, startsAt REQUIRED, places REQUIRED"],
      reviews: [{ ...contentDrafts.reviews, courseId: null, permission: "" }, "permission REQUIRED"],
    };
    const [content, problem] = missing[kind];
    const item = kind === "pages" ? await saveItem(editor!, kind, await pageItem("about"), content) : await addItem(editor!, kind, content);
    expect(await refusal(sendItemAction(editor!, kind, item, "publish"))).toBe(`VALIDATION_FAILED, ${problem}`);
    expect((await readItem(editor!, kind, item.id)).working?.state).toBe("draft");
  });
});

describe("changes at the same time", () => {
  it("one save wins, a repeated save succeeds, and a repeated request happens once", async () => {
    const key = randomUUID();
    const parts = { kind: "articles" };
    const content = article();
    const replies = await Promise.all([1, 2, 3].map(() => editor!.browser.send("POST /site-content/[kind]", { content }, { parts, key })));
    const ids = await Promise.all(replies.map(async (reply) => contentItemSchema("articles").parse(await reply.json()).id));
    expect(new Set(ids).size).toBe(1);
    const id = ids[0]!;
    const save = (person: Staff, byline: string, version = 1) =>
      person.browser.send("PUT /site-content/[kind]/[id]/draft", { version, content: { ...content, byline: { en: byline, "zh-HK": byline } } }, { parts: { ...parts, id } });
    const races = await Promise.all([save(editor!, "One"), save(otherEditor!, "Two")]);
    expect(races.map(({ status }) => status).sort()).toEqual([200, 409]);
    const [winner, name] = races[0]!.ok ? ([editor!, "One"] as const) : ([otherEditor!, "Two"] as const);
    expect((await save(winner, name)).status).toBe(200);
    expect((await readItem(editor!, "articles", id)).version).toBe(2);
    const publishing = await Promise.all([sendItemAction(editor!, "articles", { id, version: 2 }, "publish"), sendItemAction(otherEditor!, "articles", { id, version: 2 }, "publish")]);
    expect(publishing.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("addresses are unique within a kind, archived items included, and fixed once public", async () => {
    const content = article();
    const taken = await actOnItem(editor!, "articles", await addItem(editor!, "articles", content), "archive");
    const add = (kind: ContentKind, body: object) => editor!.browser.send("POST /site-content/[kind]", { content: body }, { parts: { kind } });
    expect(await refusal(add("articles", content))).toBe("VALIDATION_FAILED, slug ALREADY_USED");
    const other = await addItem(editor!, "articles", article());
    const save = (item: { id: string; version: number }, body: object) =>
      editor!.browser.send("PUT /site-content/[kind]/[id]/draft", { version: item.version, content: body }, { parts: { kind: "articles", id: item.id } });
    expect(await refusal(save(other, content))).toBe("VALIDATION_FAILED, slug ALREADY_USED");
    // Another kind has its own addresses.
    expect((await add("tutors", { ...contentDrafts.tutors, slug: content.slug })).status).toBe(201);
    const published = await actOnItem(editor!, "articles", other, "publish");
    expect(await refusal(save(published, article()))).toBe("VALIDATION_FAILED, slug INVALID_FORMAT");
    expect(taken.archived).toBe(true);
  });
});

describe("a schedule", () => {
  it("opens an article by itself, and editing it takes it back to a draft", async () => {
    const content = article();
    const item = await publishItem(editor!, "articles", content, { publishAt: "2099-01-01T00:00:00Z" });
    expect(item).toMatchObject({ working: { state: "scheduled", publishAt: "2099-01-01T00:00:00.000Z" }, slugFixed: false, canEdit: true, actions: ["publish"] });
    expect(await refusal(readArticle(content.slug))).toBe("NOT_FOUND");
    const edited = await saveItem(editor!, "articles", item, { ...content, slug: content.slug });
    expect(edited.working).toMatchObject({ number: 1, state: "draft" });
    await actOnItem(editor!, "articles", edited, "publish", { publishAt: "2099-01-01T00:00:00Z" });
    await letTimePass(item.id);
    expect((await readArticle(content.slug)).status).toBe(200);
  });

  it("keeps the public version until the next one is due, and none returns after a withdrawal", async () => {
    const content = article();
    const first = await publishItem(editor!, "articles", content);
    const next = await saveItem(editor!, "articles", first, { ...content, title: { en: "Next", "zh-HK": "下一篇" } });
    const scheduled = await actOnItem(editor!, "articles", next, "publish", { publishAt: "2099-01-01T00:00:00Z" });
    const title = async () => articleSchema.parse(await (await readArticle(content.slug)).json()).title;
    expect(await title()).toBe(content.title.en);
    const withdrawn = await actOnItem(editor!, "articles", scheduled, "withdraw");
    expect(withdrawn).toMatchObject({ working: { state: "draft" }, live: { state: "withdrawn" } });
    expect(await refusal(readArticle(content.slug))).toBe("NOT_FOUND");
    await actOnItem(editor!, "articles", withdrawn, "publish");
    expect(await title()).toBe("Next");
  });
});

describe("pages", () => {
  it("are the fixed ones, and nobody adds, archives or renames one", async () => {
    const { items } = await list("pages");
    expect(items.map(({ pageKey }) => pageKey)).toEqual(["home", "announcement", "about", "contact", "terms", "privacy", "refunds", "community"]);
    expect(await refusal(editor!.browser.send("POST /site-content/[kind]", { content: contentDrafts.pages }, { parts: { kind: "pages" } }))).toBe("ACTION_FORBIDDEN");
    const contact = await pageItem("contact");
    expect(await refusal(sendItemAction(editor!, "pages", contact, "archive"))).toBe("ACTION_FORBIDDEN");
    const body = { version: contact.version, content: contentDrafts.pages };
    expect(await refusal(editor!.browser.send("PUT /site-content/[kind]/[id]/draft", body, { parts: { kind: "pages", id: contact.id } }))).toBe("VALIDATION_FAILED, key INVALID_FORMAT");
  });

  it("need a text, apart from the two parts of the home page", async () => {
    const empty = { en: [], "zh-HK": [] };
    const contact = await saveItem(editor!, "pages", await pageItem("contact"), { ...contentDrafts.pages, key: "contact", body: empty });
    expect(await refusal(sendItemAction(editor!, "pages", contact, "publish"))).toBe("VALIDATION_FAILED, body.en REQUIRED, body.zh-HK REQUIRED");
    const home = await saveItem(editor!, "pages", await pageItem("home"), { ...contentDrafts.pages, key: "home", body: empty });
    await actOnItem(editor!, "pages", home, "publish");
    const keys = async () => (await read(publicPagesResponseSchema, visitor, "GET /pages", undefined, { query: publicly.en })).items.map(({ key }) => key);
    expect(await keys()).toEqual(["home"]);
  });

  it.each(legalPageKeys)("%s is published by a Super admin only, or not at all yet", async (key) => {
    const item = await saveItem(editor!, "pages", await pageItem(key), { ...contentDrafts.pages, key });
    expect(item.actions).toEqual([]);
    expect(await refusal(sendItemAction(editor!, "pages", item, "publish"))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(sendItemAction(editor!, "pages", item, "withdraw"))).toBe("ACTION_FORBIDDEN");
    if (key === "terms" || key === "privacy") {
      expect((await readItem(admin!, "pages", item.id)).actions).toEqual([]);
      expect(await refusal(sendItemAction(admin!, "pages", item, "publish"))).toBe("FEATURE_UNAVAILABLE");
      return;
    }
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '11 minutes'");
    expect(await refusal(sendItemAction(admin!, "pages", item, "publish"))).toBe("PASSWORD_REQUIRED");
    await refreshProof(server);
    const published = await actOnItem(admin!, "pages", item, "publish");
    expect(await refusal(sendItemAction(editor!, "pages", published, "withdraw"))).toBe("ACTION_FORBIDDEN");
    await actOnItem(admin!, "pages", published, "withdraw");
  });
});

describe("the order", () => {
  it("accepts the longest lists that its schema allows", async () => {
    const ids = Array.from({ length: 500 }, () => randomUUID());
    // Read in full, then refused only because no such items exist.
    expect(await refusal(editor!.browser.send("PUT /site-content/[kind]/order", { from: ids, to: ids.toReversed() }, { parts: { kind: "faqs" } }))).toBe("CONFLICT");
  });

  it.each(orderedKinds)("%s: is the one staff chose, for visitors too", async (kind) => {
    await server.sql("update app.content_items set archived = true where kind = $1", [kind]);
    const items = [];
    for (let n = 0; n < 3; n++) items.push(await publishItem(editor!, kind, { ...contentDrafts[kind], ...(kind === "tutors" ? { slug: slug() } : {}), ...(kind === "reviews" ? { courseId: null } : {}) } as never));
    const [a, b, c] = items.map(({ id }) => id) as [string, string, string];
    const ids = async () => (await list(kind)).items.map(({ id }) => id);
    expect(await ids()).toEqual([a, b, c]);
    const order = (from: string[], to: string[], person = editor!) => person.browser.send("PUT /site-content/[kind]/order", { from, to }, { parts: { kind } });
    expect((await order([a, b, c], [c, a, b])).status).toBe(204);
    expect((await order([a, b, c], [c, a, b])).status).toBe(204); // The first reply may have been lost.
    expect(await refusal(order([a, b, c], [b, a, c], otherEditor!))).toBe("CONFLICT");
    expect(await refusal(order([c, a], [a, c]))).toBe("CONFLICT");
    const races = await Promise.all([order([c, a, b], [a, b, c]), order([c, a, b], [b, a, c], otherEditor!)]);
    expect(races.map(({ status }) => status).sort()).toEqual([204, 409]);
    const now = await ids();
    const page = await list(kind, "?limit=2");
    expect([...page.items, ...(await list(kind, `?limit=2&cursor=${page.nextCursor}`)).items].map(({ id }) => id)).toEqual(now);
    if (kind === "faqs") {
      const shown = await read(faqsResponseSchema, visitor, "GET /faqs", undefined, { query: publicly.en });
      expect(shown.items.map(({ id }) => id)).toEqual(now);
    }
    const added = await addItem(editor!, kind, { ...items[0]!.content, ...(kind === "tutors" ? { slug: slug() } : {}) } as never);
    expect((await ids()).at(-1)).toBe(added.id);
  });

  it("belongs only to the kinds that have one", async () => {
    expect(await refusal(editor!.browser.send("PUT /site-content/[kind]/order", { from: [], to: [] }, { parts: { kind: "articles" } }))).toBe("NOT_FOUND");
  });
});

describe("what visitors read", () => {
  it("is exactly the shared examples, in each language", async () => {
    await server.sql("update app.content_items set archived = true where kind <> 'pages'");
    const profile = await publishItem(editor!, "tutors", { ...contentDrafts.tutors });
    const content = courseLike("example-algebra-s6", { tutors: [profile.id] });
    const course = await publishCourse(tutor!, admin!, content);
    const page = await actOnItem(editor!, "pages", await saveItem(editor!, "pages", await pageItem("about"), contentDrafts.pages), "publish");
    await publishItem(editor!, "articles", contentDrafts.articles);
    const faq = await publishItem(editor!, "faqs", contentDrafts.faqs);
    const batch = await publishItem(editor!, "batches", { ...contentDrafts.batches, courseId: course.id });
    const review = await publishItem(editor!, "reviews", { ...contentDrafts.reviews, courseId: course.id });

    for (const locale of ["en", "zh-HK"] as const) {
      const query = publicly[locale];
      const at = <T extends object>(example: T, keys: Partial<T>) => ({ ...example, ...keys });
      const since = expect.any(String) as unknown as string;
      const shownPage = await read(publicPageSchema, visitor, "GET /pages/[key]", undefined, { parts: { key: "about" }, query });
      expect(shownPage).toEqual(at(examples.examplePage(locale), { updatedAt: page.live!.since }));
      const shownArticle = await read(articleSchema, visitor, "GET /articles/[slug]", undefined, { parts: { slug: "example-article" }, query });
      const wanted = at(examples.exampleArticle(locale), { publishedAt: since, updatedAt: since });
      expect(shownArticle).toEqual(wanted);
      const { body: _body, updatedAt: _updatedAt, ...summary } = wanted;
      expect([_body.length > 0, Boolean(_updatedAt)]).toEqual([true, true]);
      expect((await read(articlesResponseSchema, visitor, "GET /articles", undefined, { query })).items).toEqual([summary]);
      expect((await read(faqsResponseSchema, visitor, "GET /faqs", undefined, { query })).items).toEqual([at(examples.exampleFaq(locale), { id: faq.id })]);
      expect((await read(faqsResponseSchema, visitor, "GET /faqs", undefined, { query: `${query}&topic=payments` })).items).toEqual([]);
      expect((await read(tutorsResponseSchema, visitor, "GET /tutors", undefined, { query })).items).toEqual([examples.exampleTutor(locale)]);
      const reviews = await visitor.send("GET /reviews", undefined, { query });
      const text = await reviews.text();
      expect(text).not.toContain("Made up for tests");
      expect(reviewsResponseSchema.parse(JSON.parse(text)).items).toEqual([at(examples.exampleReview(locale), { id: review.id })]);

      const exampleBatch = at(examples.exampleBatch(locale), { id: batch.id, startsAt: "2027-03-06T02:00:00.000Z", enrolmentClosesAt: "2027-03-05T15:59:00.000Z" });
      expect((await read(batchesResponseSchema, visitor, "GET /batches", undefined, { query })).items).toEqual([exampleBatch]);
      const detail = await read(courseDetailSchema, visitor, "GET /courses/[slug]", undefined, { parts: { slug: "example-algebra-s6" }, query });
      const example = examples.exampleCourseDetail(locale);
      expect(detail).toEqual({
        ...example,
        id: course.id,
        batches: [exampleBatch],
        modules: example.modules.map((part, index) => ({
          ...part,
          id: content.modules[index]!.id,
          lessons: part.lessons.map((lesson, place) => ({ ...lesson, id: content.modules[index]!.lessons[place]!.id })),
        })),
      });
    }

    // A hidden course is not named anywhere.
    await act(admin!, course, "withdraw");
    const query = publicly.en;
    expect((await read(reviewsResponseSchema, visitor, "GET /reviews", undefined, { query })).items[0]!.course).toBeNull();
    expect((await read(batchesResponseSchema, visitor, "GET /batches", undefined, { query })).items).toEqual([]);
    expect(await refusal(visitor.send("GET /courses/[slug]", undefined, { parts: { slug: "example-algebra-s6" }, query }))).toBe("NOT_FOUND");
    await act(admin!, { ...course, version: course.version + 1 }, "publish");
    // A withdrawn profile leaves its courses, which stay.
    await actOnItem(editor!, "tutors", profile, "withdraw");
    expect((await read(coursesResponseSchema, visitor, "GET /courses", undefined, { query: `${query}&tutor=example-tutor` })).items).toEqual([]);
    const detail = await read(courseDetailSchema, visitor, "GET /courses/[slug]", undefined, { parts: { slug: "example-algebra-s6" }, query });
    expect(detail.tutors).toEqual([]);
  });

  it("has the nearest batches first, and none that has started", async () => {
    await server.sql("update app.content_items set archived = true where kind = 'batches'");
    const course = await publishCourse(tutor!, admin!, courseLike(slug()));
    const other = await publishCourse(tutor!, admin!, courseLike(slug()));
    const day = 24 * 60 * 60 * 1000;
    const inDays = (days: number) => new Date(Date.now() + days * day).toISOString();
    const batch = (starts: number, closes: number, changes: object = {}) =>
      publishItem(editor!, "batches", { ...contentDrafts.batches, courseId: course.id, startsAt: inDays(starts), enrolmentClosesAt: inDays(closes), ...changes });
    const far = await batch(40, 39);
    const near = await batch(2, -1);
    await batch(-1, -2);
    const middle = await batch(10, 9);
    const elsewhere = await batch(20, 19, { courseId: other.id });
    const shown = async (query = "") => (await read(batchesResponseSchema, visitor, "GET /batches", undefined, { query: `${publicly.en}${query}` }));
    const three = await shown("&limit=3");
    expect(three.items.map(({ id, enrolment }) => [id, enrolment])).toEqual([[near.id, "closed"], [middle.id, "notOpenYet"], [elsewhere.id, "notOpenYet"]]);
    expect((await shown(`&limit=3&cursor=${three.nextCursor}`)).items.map(({ id }) => id)).toEqual([far.id]);
    const detail = async (address: string) => read(courseDetailSchema, visitor, "GET /courses/[slug]", undefined, { parts: { slug: address }, query: publicly.en });
    expect((await detail(course.content.slug!)).batches.map(({ id }) => id)).toEqual([near.id, middle.id, far.id]);
    expect((await detail(course.content.slug!)).enrolment).toBe("notOpenYet");
    for (const item of [far, middle]) await actOnItem(editor!, "batches", item, "withdraw");
    expect((await detail(course.content.slug!)).enrolment).toBe("closed");
    const wrong = await addItem(editor!, "batches", { ...contentDrafts.batches, courseId: course.id, startsAt: inDays(1), enrolmentClosesAt: inDays(2) });
    expect(await refusal(sendItemAction(editor!, "batches", wrong, "publish"))).toBe("VALIDATION_FAILED, enrolmentClosesAt INVALID_FORMAT");
    const unknown = await addItem(editor!, "batches", { ...contentDrafts.batches, courseId: randomUUID() });
    expect(await refusal(sendItemAction(editor!, "batches", unknown, "publish"))).toBe("VALIDATION_FAILED, courseId INVALID_FORMAT");
    expect((await list("batches")).items.map(({ id }) => id).slice(0, 2)).toEqual([expect.any(String), wrong.id]);
  });
});
