import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bannersResponseSchema, campaignSchema, managedBannerSchema, managedBannersResponseSchema, campaignsResponseSchema, type Campaign, type ManagedBanner } from "../../src/contracts/campaigns";
import { managedMenusSchema, siteMediaResponseSchema, siteMediaSchema, siteMenusSchema, type SiteMedia } from "../../src/contracts/operations";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { png, sendFile } from "./file-records";
import { names } from "./learning-records";
import { coupon, paidOrder, publicCourse } from "./order-records";
import { actOnItem, addItem, read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let marketing: Staff;
let content: Staff;
let tutor: Staff;
let student: Browser;
let person: string;
let course: string;
const visitor = new Browser();

beforeAll(async () => {
  server = await startServer();
  [admin, marketing, content, tutor] = [
    await staffMember(server, "banner-admin@example.invalid", "admin"), await staffMember(server, "banner-marketing@example.invalid", "marketing"),
    await staffMember(server, "banner-content@example.invalid", "content"), await staffMember(server, "banner-tutor@example.invalid", "tutor"),
  ];
  student = await registerFully(server, "banner-student@example.invalid");
  person = await idOf(server, "banner-student@example.invalid");
  course = await publicCourse(server);
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("update app.campaigns set state = 'ended'");
});

const run = async () => (await import("../../src/server/jobs/run")).runJobs();
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const everyone = { who: "everyone", forms: [], subjects: [], hasCourseIds: [], lacksCourseIds: [] };
const plan = (changes: object = {}) => ({ name: "Mock week", startsAt: inDays(-1), endsAt: inDays(7), audience: everyone, showsPerDay: 3, couponId: null, ...changes });
const create = (changes: object = {}) => read(campaignSchema, marketing.browser, "POST /campaigns", plan(changes));
const act = (campaign: Campaign, action: string, options: object = {}) => marketing.browser.send("POST /campaigns/[id]/actions", { action, version: campaign.version }, { parts: { id: campaign.id }, ...options });
const done = async (reply: Promise<Response>) => {
  const response = await reply;
  expect(response.status, await response.clone().text()).toBe(200);
  return campaignSchema.parse(await response.json());
};
const words = (en: string) => ({ en, "zh-HK": "模擬試週" });
const banner = (campaignId: string, changes: object = {}) => ({ campaignId, place: "homeTop", priority: 50, title: names("Mock week"), words: words("Try a paper"), button: words("See it"), mediaId: null, phoneMediaId: null, target: { kind: "none" }, ...changes });
const addBanner = (campaign: Campaign, changes: object = {}) => read(managedBannerSchema, content.browser, "POST /managed-banners", banner(campaign.id, changes));
/** A campaign that runs now, with one banner. */
async function running(changes: object = {}, look: object = {}): Promise<{ campaign: Campaign; shown: ManagedBanner }> {
  const draft = await create(changes);
  const shown = await addBanner(draft, look);
  return { campaign: await done(act(draft, "schedule")), shown };
}
const show = async (browser: Browser, place = "homeTop") => (await read(bannersResponseSchema, browser, "GET /banners", undefined, { query: `?locale=en&place=${place}` })).items;
const count = (browser: Browser, showId: string, event: string) => browser.send("POST /banner-events", { showId, event });
const now = (campaign: Campaign) => read(campaignSchema, marketing.browser, "GET /campaigns/[id]", undefined, { id: campaign.id });

async function addPicture(staff = content): Promise<SiteMedia> {
  const file = await sendFile(staff.browser, { purpose: "sitePicture", type: "image/png", bytes: png() });
  return read(siteMediaSchema, staff.browser, "POST /site-media", { fileId: file.id, description: words("A desk"), credit: "Made up" });
}
const open = (browser: Browser, id: string) => browser.send("GET /site-media/[id]/picture", undefined, { parts: { id } });

describe("a picture of the site", () => {
  it("is found by its words, and only those who choose pictures add or change it", async () => {
    const media = await addPicture();
    expect(media).toMatchObject({ width: 1, height: 1, usedIn: 0, archived: false, version: 1 });
    expect((await read(siteMediaResponseSchema, admin.browser, "GET /site-media", undefined, { query: "?q=desk" })).items.map(({ id }) => id)).toContain(media.id);
    expect((await read(siteMediaResponseSchema, admin.browser, "GET /site-media", undefined, { query: "?q=nothing" })).items).toEqual([]);
    expect(await refusal(tutor.browser.send("GET /site-media"))).toBe("FORBIDDEN");
    // Marketing chooses from them, and changes none.
    expect((await read(siteMediaResponseSchema, marketing.browser, "GET /site-media", undefined, { query: "?q=desk" })).items.map(({ id }) => id)).toContain(media.id);
    expect(await refusal(marketing.browser.send("POST /site-media", { fileId: randomUUID(), description: words("A desk"), credit: "Made up" }))).toBe("FORBIDDEN");
    expect(await refusal(tutor.browser.send("POST /files", { purpose: "sitePicture", name: "a", type: "image/png", bytes: 9 }))).toBe("ACTION_FORBIDDEN");
    const body = { version: 1, description: words("A chair"), credit: "", archived: false };
    const saved = await read(siteMediaSchema, content.browser, "PUT /site-media/[id]", body, { id: media.id });
    expect(saved).toMatchObject({ version: 2, description: words("A chair") });
    expect(await read(siteMediaSchema, content.browser, "PUT /site-media/[id]", body, { id: media.id })).toEqual(saved);
    expect(await refusal(content.browser.send("PUT /site-media/[id]", { ...body, credit: "x" }, { id: media.id }))).toBe("CONFLICT");
    // The same file cannot be two pictures, and nobody uses a file of someone else.
    expect(await refusal(content.browser.send("POST /site-media", { fileId: media.fileId, description: words("x"), credit: "" }))).toBe("VALIDATION_FAILED, fileId INVALID_FORMAT");
    expect(await refusal(admin.browser.send("POST /site-media", { fileId: randomUUID(), description: words("x"), credit: "" }))).toBe("VALIDATION_FAILED, fileId INVALID_FORMAT");
  });

  it("is public only while a banner that runs shows it, and cannot be archived until then", async () => {
    const media = await addPicture();
    expect(await refusal(open(visitor, media.id))).toBe("NOT_FOUND");
    expect((await open(marketing.browser, media.id)).headers.get("Cache-Control")).toBe("private, no-store");
    const { campaign } = await running({}, { mediaId: media.id });
    const opened = await open(visitor, media.id);
    expect([opened.status, opened.headers.get("Content-Type"), opened.headers.get("Set-Cookie")]).toEqual([200, "image/png", null]);
    expect(opened.headers.get("Cache-Control")).toContain("public");
    expect((await show(visitor))[0]!.picture).toEqual({ url: media.url, width: 1, height: 1, description: "A desk" });
    const archive = { version: 1, description: words("A desk"), credit: "Made up", archived: true };
    expect(await refusal(content.browser.send("PUT /site-media/[id]", archive, { id: media.id }))).toBe("ACTION_FORBIDDEN");
    await done(act(campaign, "end"));
    expect(await refusal(open(visitor, media.id))).toBe("NOT_FOUND");
    expect((await read(siteMediaSchema, content.browser, "PUT /site-media/[id]", archive, { id: media.id })).archived).toBe(true);
    expect(await refusal(content.browser.send("POST /managed-banners", banner((await create()).id, { mediaId: media.id })))).toBe("VALIDATION_FAILED, mediaId INVALID_FORMAT");
  });
});

describe("the menus", () => {
  it("leave out what is not public, and change at once for everyone", async () => {
    const menus = () => read(siteMenusSchema, visitor, "GET /site-menus", undefined, { query: "?locale=en" });
    expect((await menus()).footer).toEqual([{ kind: "page", key: "help" }]);
    const article = await addItem(content, "articles", {
      slug: "first-steps", title: names("First steps"), summary: names("A start"), byline: names("The team"), artwork: "general",
      body: { en: [{ kind: "paragraph", text: "Made up" }], "zh-HK": [{ kind: "paragraph", text: "虛構" }] },
    });
    const entry = { kind: "article", slug: "first-steps", title: names("First steps") };
    const body = { version: 0, header: [{ kind: "page", key: "courses" }, entry], footer: [] };
    const saved = await read(managedMenusSchema, content.browser, "PUT /managed-menus", body);
    expect(saved).toEqual({ ...body, version: 1 });
    expect(await read(managedMenusSchema, content.browser, "PUT /managed-menus", body)).toEqual(saved);
    expect((await menus()).header).toEqual([{ kind: "page", key: "courses" }]);
    await actOnItem(content, "articles", article, "publish");
    expect((await menus()).header).toEqual(body.header);
    expect(await refusal(content.browser.send("PUT /managed-menus", { ...body, version: 1, footer: [{ kind: "page", key: "help" }, { kind: "page", key: "help" }, { ...entry, slug: "not-there" }] }))).toBe("VALIDATION_FAILED, footer.1.key INVALID_FORMAT, footer.2.slug INVALID_FORMAT");
    expect(await refusal(content.browser.send("PUT /managed-menus", { ...body, header: [] }))).toBe("CONFLICT");
    expect(await refusal(marketing.browser.send("GET /managed-menus"))).toBe("FORBIDDEN");
  });
});

describe("a campaign", () => {
  it("is scheduled, paused, resumed and ended, and shows its banners only while it runs", async () => {
    const draft = await create();
    expect(draft).toMatchObject({ state: "draft", actions: ["schedule"], orders: null, revenueCents: null });
    expect(await refusal(act(draft, "schedule"))).toBe("VALIDATION_FAILED, banners REQUIRED");
    const added = await addBanner(draft);
    expect(await show(visitor)).toEqual([]);
    const key = randomUUID();
    const runs = await done(act(draft, "schedule", { key }));
    expect(runs).toMatchObject({ state: "running", banners: 1, actions: ["pause", "end"] });
    expect(await done(act(draft, "schedule", { key }))).toEqual(runs);
    expect(await refusal(act(draft, "end"))).toBe("CONFLICT");
    expect(await show(visitor)).toMatchObject([{ id: added.id, title: "Mock week", words: "Try a paper", button: "See it", picture: null, target: { kind: "none" } }]);
    expect(await show(visitor, "strip")).toEqual([]);
    expect(await refusal(marketing.browser.send("PUT /campaigns/[id]", { ...plan(), version: runs.version }, { id: runs.id }))).toBe("ACTION_FORBIDDEN");
    const paused = await done(act(runs, "pause"));
    expect(await show(visitor)).toEqual([]);
    const later = await read(campaignSchema, marketing.browser, "PUT /campaigns/[id]", { ...plan({ startsAt: inDays(1) }), version: paused.version }, { id: runs.id });
    const resumed = await done(act(later, "resume"));
    expect(resumed.state).toBe("scheduled");
    expect(await show(visitor)).toEqual([]);
    expect((await done(act(resumed, "end"))).actions).toEqual([]);
    expect(await refusal(content.browser.send("POST /managed-banners", banner(runs.id)))).toBe("ACTION_FORBIDDEN");
    expect((await read(campaignsResponseSchema, admin.browser, "GET /campaigns", undefined, { query: "?state=ended" })).items.map(({ id }) => id)).toContain(runs.id);
  });

  it("is for Marketing and Super admins, while Content only makes banners", async () => {
    const draft = await create();
    for (const { browser } of [content, tutor]) expect(await refusal(browser.send("GET /campaigns/[id]", undefined, { id: draft.id }))).toBe("FORBIDDEN");
    expect(await refusal(tutor.browser.send("GET /managed-banners"))).toBe("FORBIDDEN");
    const added = await addBanner(draft);
    const body = { ...banner(draft.id, { priority: 60 }), version: 1, archived: false };
    const saves = await Promise.all([1, 2].map((priority) => content.browser.send("PUT /managed-banners/[id]", { ...body, priority }, { id: added.id })));
    expect(saves.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await read(managedBannersResponseSchema, marketing.browser, "GET /managed-banners", undefined, { query: `?campaignId=${draft.id}` })).items).toHaveLength(1);
    expect(await refusal(content.browser.send("PUT /managed-banners/[id]", { ...body, version: 2, campaignId: (await create()).id }, { id: added.id }))).toBe("VALIDATION_FAILED, campaignId INVALID_FORMAT");
  });

  it("is refused with a target that nobody can open, and hides a banner whose target stops being public", async () => {
    const draft = await create();
    await addBanner(draft, { target: { kind: "course", slug: "not-there" } });
    expect(await refusal(act(draft, "schedule"))).toBe("VALIDATION_FAILED, target INVALID_FORMAT");
    const [{ slug }] = await server.sql<{ slug: string }>("select slug from app.courses where id = $1", [course]) as [{ slug: string }];
    await running({}, { target: { kind: "course", slug } });
    expect(await show(visitor)).toHaveLength(1);
    await server.sql("update app.course_versions set public_from = now() + interval '1 day' where course_id = $1", [course]);
    expect(await show(visitor)).toEqual([]);
    await server.sql("update app.course_versions set public_from = now() - interval '1 day' where course_id = $1", [course]);
  });

  it("chosen by what we know about people needs 20 of them, and their consent", async () => {
    const chosen = { audience: { ...everyone, who: "students", forms: ["s5"] } };
    const draft = await create(chosen);
    await addBanner(draft);
    expect(await refusal(act(draft, "schedule"))).toBe("VALIDATION_FAILED, audience INVALID_FORMAT");
    expect(await refusal(marketing.browser.send("POST /campaigns", plan({ audience: { ...everyone, who: "visitors", forms: ["s5"], hasCourseIds: [randomUUID()] } })))).toBe("VALIDATION_FAILED, audience.who INVALID_FORMAT, audience.hasCourseIds.0 INVALID_FORMAT");
    await server.sql(`with people as (insert into identity.users (email, name, language) select 'crowd-' || n || '@example.invalid', '', 'en' from generate_series(1, 20) n returning id),
      roles as (insert into app.workspace_access (person_id, workspace) select id, 'student' from people),
      agreed as (insert into app.consents (person_id, kind, given) select id, 'marketing', true from people)
      insert into app.preferences (person_id, avatar, form, display) select id, 'none', 's5', '{}' from people`);
    await done(act(draft, "schedule"));
    await server.sql("insert into app.preferences (person_id, avatar, form, display) values ($1, 'none', 's5', '{}') on conflict (person_id) do update set form = 's5'", [person]);
    expect(await show(student)).toEqual([]);
    await student.send("PUT /account/marketing-consent", { marketingConsent: true, marketingShown: { wording: "account-1", language: "en" } });
    expect(await show(student)).toHaveLength(1);
    expect(await show(visitor)).toEqual([]);
    await student.send("PUT /account/marketing-consent", { marketingConsent: false, marketingShown: { wording: "account-1", language: "en" } });
    expect(await show(student)).toEqual([]);
  });
});

describe("counting", () => {
  it("counts each showing once, whatever is sent again, and takes no made-up one", async () => {
    const { campaign } = await running({ showsPerDay: 2 });
    const [first] = await show(visitor);
    const replies = await Promise.all([1, 2, 3].map(() => count(visitor, first!.showId, "shown")));
    expect(replies.map(({ status }) => status)).toEqual([204, 204, 204]);
    await count(visitor, first!.showId, "pressed");
    await count(visitor, first!.showId, "pressed");
    expect(await now(campaign)).toMatchObject({ shown: 1, pressed: 1, orders: 0, revenueCents: 0 });
    const wrong = `${first!.showId.slice(0, -1)}${first!.showId.endsWith("0") ? "1" : "0"}`;
    for (const showId of [wrong, randomUUID()]) expect(await refusal(count(visitor, showId, "shown"))).toBe("NOT_FOUND");
    // A visitor leaves nothing that says who it was.
    expect(await server.sql("select person_id from app.banner_showings")).toEqual([{ person_id: null }]);
    // Twice a day for one person, and never again once it is hidden.
    for (const left of [1, 1, 0]) {
      const items = await show(student);
      expect(items).toHaveLength(left);
      if (items[0]) await count(student, items[0].showId, "shown");
    }
    await server.sql("update app.banner_showings set shown_at = shown_at - interval '1 day'");
    const [again] = await show(student);
    expect((await count(student, again!.showId, "hidden")).status).toBe(204);
    expect(await show(student)).toEqual([]);
    expect(await show(visitor)).toHaveLength(1);
  });

  it("puts at most three in order, and gives a paid order to the campaign that was pressed before", async () => {
    await coupon(server, "WEEK-10");
    const [{ id: couponId }] = await server.sql<{ id: string }>("select id from app.coupons") as [{ id: string }];
    const { campaign } = await running({ couponId });
    for (const priority of [90, 10, 70]) await addBanner(campaign, { priority });
    const items = await show(student);
    expect(items).toHaveLength(3);
    const listed = await read(managedBannersResponseSchema, marketing.browser, "GET /managed-banners", undefined, { query: `?campaignId=${campaign.id}` });
    expect(items.map(({ id }) => listed.items.find((one) => one.id === id)!.priority)).toEqual([90, 70, 50]);
    await count(student, items[0]!.showId, "pressed");
    const { payment } = await paidOrder(server, person, [{ course }]);
    const after = await now(campaign);
    const [{ total }] = await server.sql<{ total: number }>("select amount_cents as total from app.payments where id = $1", [payment]) as [{ total: number }];
    expect(after).toMatchObject({ orders: 1, revenueCents: total });
    // Later nobody can see who pressed it, and the count stays.
    await server.sql("update app.banner_showings set pressed_at = now() - interval '9 days', created_at = now() - interval '9 days'");
    await server.sql("update app.banner_showings set pressed_at = (select paid_at - interval '1 hour' from app.orders where person_id = $1 order by paid_at desc limit 1)", [person]);
    await server.sql("update app.banner_showings set created_at = now() - interval '9 days'");
    await run();
    expect(await now(campaign)).toMatchObject({ orders: 1, revenueCents: total });
  });
});
