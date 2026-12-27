import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { coursesResponseSchema } from "../../src/contracts/catalogue";
import { managedCourseSchema } from "../../src/contracts/publishing";
import { contentDrafts } from "../support/catalogue-examples";
import { Browser, logLines, restartWith, startServer, type TestServer } from "./browser";
import { act, courseLike, publishCourse, publishItem, read, refreshProof, refusal, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

/** Stands in for Upstash, and speaks the two commands we use. */
const kept = new Map<string, { copy: string; endsAt: number }>();
const commands: string[][] = [];
let mood: "well" | "refusing" | "silent" | "confused" = "well";
const token = "made-up-token";
const upstash: Server = createServer((request, response) => {
  let text = "";
  request.on("data", (part) => (text += part));
  request.on("end", () => {
    const command = JSON.parse(text) as string[];
    commands.push(command);
    if (mood === "silent") return;
    if (mood === "refusing" || request.headers.authorization !== `Bearer ${token}`) return void response.writeHead(401).end("{}");
    if (mood === "confused") return void response.end(JSON.stringify({ result: '{"items":"nonsense"}' }));
    const [name, key = "", copy = "", , life] = command;
    if (name === "SET") kept.set(key, { copy, endsAt: Date.now() + Number(life) });
    const found = kept.get(key);
    response.end(JSON.stringify({ result: name === "SET" ? "OK" : found && found.endsAt > Date.now() ? found.copy : null }));
  });
});

let server: TestServer;
let [tutor, admin]: Staff[] = [];
let settings: Record<string, string>;
const visitor = new Browser();
const titles = async () =>
  (await read(coursesResponseSchema, visitor, "GET /courses", undefined, { query: "?locale=en" })).items.map(({ slug }) => slug);
const named = (name: string) => commands.filter(([command]) => command === name);
const written = (count: number) => vi.waitFor(() => expect(kept.size).toBe(count));

beforeAll(async () => {
  await new Promise<void>((resolve) => void upstash.listen(0, "127.0.0.1", resolve));
  settings = { UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${(upstash.address() as AddressInfo).port}`, UPSTASH_REDIS_REST_TOKEN: token };
  server = await startServer(settings);
  tutor = await staffMember(server, "tutor@example.invalid", "tutor");
  admin = await staffMember(server, "admin@example.invalid", "admin");
}, 60_000);
afterAll(async () => {
  await server?.stop();
  upstash.closeAllConnections();
  upstash.close();
});
beforeEach(async () => {
  await refreshProof(server);
  mood = "well";
  // A restart also ends the pause after a failure.
  restartWith(settings);
  kept.clear();
  commands.length = 0;
});

describe("the cache", () => {
  it("answers a repeat, and never after a publication or a withdrawal", async () => {
    const course = await publishCourse(tutor!, admin!, courseLike("example-cached"));
    expect(await titles()).toEqual(["example-cached"]);
    await written(1);
    // Behind the server's back, to see where the reply comes from.
    const list = async () => (await visitor.send("GET /courses", undefined, { query: "?locale=en" })).json();
    const before = await list();
    await server.sql("update app.course_versions set content = jsonb_set(content, '{title,en}', '\"Changed\"') where course_id = $1", [course.id]);
    expect(await list()).toEqual(before);
    kept.clear();
    expect(await list()).toMatchObject({ items: [{ title: "Changed" }] });

    const withdrawn = await act(admin!, course, "withdraw");
    expect(await titles()).toEqual([]);
    expect(await refusal(visitor.send("GET /courses/[slug]", undefined, { parts: { slug: "example-cached" }, query: "?locale=en" }))).toBe("NOT_FOUND");
    const back = await act(admin!, withdrawn, "publish");
    expect(await titles()).toEqual(["example-cached"]);
    await act(admin!, back, "withdraw");
  });

  it("ends its copies when a scheduled course is due", async () => {
    const publishAt = new Date(Date.now() + 2500).toISOString();
    const course = await publishCourse(tutor!, admin!, courseLike("example-soon"), { publishAt });
    expect(await titles()).toEqual([]);
    await written(1);
    const [, , , , life] = named("SET")[0]!;
    expect(Number(life)).toBeLessThanOrEqual(2500);
    await vi.waitFor(async () => expect(await titles()).toEqual(["example-soon"]), { timeout: 5000, interval: 200 });
    // The database's clock decides, and it can be a little ahead of this one.
    expect(Date.now()).toBeGreaterThanOrEqual(Date.parse(publishAt) - 1000);
    await act(admin!, await read(managedCourseSchema, admin!.browser, "GET /managed-courses/[id]", undefined, { id: course.id }), "withdraw");
  });

  it("keeps a copy for five minutes at most, and holds nothing about a person or a search", async () => {
    await titles();
    await written(1);
    expect(Number(named("SET")[0]![4])).toBe(300_000);
    commands.length = 0;
    await visitor.send("GET /courses", undefined, { query: "?locale=en&q=algebra" });
    await visitor.send("GET /search", undefined, { query: "?locale=en&q=algebra" });
    await admin!.browser.send("GET /managed-courses");
    await admin!.browser.viewer();
    expect(commands).toEqual([]);
  });

  it("keeps languages and filters apart", async () => {
    await publishItem(admin!, "faqs", contentDrafts.faqs);
    const faqs = async (query: string) => (await visitor.send("GET /faqs", undefined, { query })).text();
    const english = await faqs("?locale=en");
    expect(await faqs("?locale=zh-HK")).not.toBe(english);
    expect(await faqs("?locale=en&limit=1&topic=payments")).not.toBe(await faqs("?locale=en&limit=1"));
    await written(4);
    expect(await faqs("?locale=en")).toBe(english);
  });

  it.each(["refusing", "silent", "confused"] as const)("when %s, changes no reply, and is left alone for a while", async (how) => {
    const course = await publishCourse(tutor!, admin!, courseLike(`example-while-${how}`));
    commands.length = 0;
    mood = how;
    for (let n = 0; n < 3; n++) expect(await titles()).toEqual([`example-while-${how}`]);
    expect(named("GET")).toHaveLength(1);
    expect(logLines.some((line) => line.includes("cache.failed"))).toBe(true);
    expect(logLines.join()).not.toContain(token);
    mood = "well";
    await act(admin!, course, "withdraw");
  });
});

describe("what the pages read on the server", () => {
  it("is found, missing or unavailable", async () => {
    const course = await publishCourse(tutor!, admin!, courseLike("example-page"));
    await publishItem(admin!, "articles", contentDrafts.articles);
    const reads = await import("../../src/server/public-reads");
    expect(await reads.readCourse("example-page", "zh-HK")).toMatchObject({ outcome: "found", data: { slug: "example-page" } });
    expect(await reads.readArticle(contentDrafts.articles.slug!, "en")).toMatchObject({ outcome: "found" });
    await act(admin!, course, "withdraw");
    for (const slug of ["example-page", "never-existed", "Not an address", "\0"]) expect(await reads.readCourse(slug, "en")).toEqual({ outcome: "missing" });
    expect(await reads.readPage("terms", "en")).toEqual({ outcome: "missing" });

    restartWith({ DATABASE_URL: "postgres://dse_request:made-up@localhost:1/dse" });
    const broken = await import("../../src/server/public-reads");
    expect(await broken.readCourse("example-page", "en")).toEqual({ outcome: "unavailable" });
    restartWith({ DATABASE_URL: server.database.runtime.href });
  });
});

describe("too many searches", () => {
  it("from one network must wait, while everyone else and the plain list go on", async () => {
    const search = (network: string, address: "GET /search" | "GET /courses" = "GET /search") =>
      visitor.send(address, undefined, { query: "?locale=en&q=algebra", headers: { "CF-Connecting-IP": network } });
    expect((await search("192.0.2.1")).status).toBe(200);
    await server.sql("update identity.attempts set hits = 300 where window_ends_at < now() + interval '61 seconds'");
    for (const address of ["GET /search", "GET /courses"] as const) {
      const refused = await search("192.0.2.1", address);
      expect(refused.status).toBe(429);
      expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
    }
    expect((await search("192.0.2.2")).status).toBe(200);
    expect((await visitor.send("GET /courses", undefined, { query: "?locale=en", headers: { "CF-Connecting-IP": "192.0.2.1" } })).status).toBe(200);
  });
});
