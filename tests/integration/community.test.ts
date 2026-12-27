import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  blocksResponseSchema, boardsResponseSchema, communityProfileSchema, decisionSchema, decisionsResponseSchema, managedBoardSchema, managedBoardsResponseSchema, moderationCaseSchema,
  moderationCasesResponseSchema, postHistoryResponseSchema, postSchema, repliesResponseSchema, revealAuthorResponseSchema, threadSchema, threadsResponseSchema, type ModerationAction, type Post,
  type Thread,
} from "../../src/contracts/community";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import { contentListSchema } from "../../src/contracts/publishing";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { giveCourse, publishWith, startCourse, takeCourse } from "./learning-records";
import { actOnItem, read, refreshProof, refusal, saveItem, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let tutor: Staff;
let admin: Staff;
let support: Staff;
let everyone: string;
let count = 0;

interface Student { browser: Browser; id: string; name: string }
beforeAll(async () => {
  server = await startServer();
  [tutor, admin, support] = [
    await staffMember(server, "talk-tutor@example.invalid", "tutor"),
    await staffMember(server, "talk-admin@example.invalid", "admin"),
    await staffMember(server, "talk-support@example.invalid", "support"),
  ];
});
afterAll(() => server?.stop());
/** As if everything so far was written some days ago, so that no limit of a day is reached. */
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("alter table app.posts disable trigger fixed");
  await server.sql("update app.posts set created_at = created_at - interval '2 days'");
  await server.sql("alter table app.posts enable trigger fixed");
});
/** Ten seconds pass. */
async function pass(seconds = 11): Promise<void> {
  await server.sql("alter table app.posts disable trigger fixed");
  await server.sql("update app.posts set created_at = created_at - $1 * interval '1 second'", [seconds]);
  await server.sql("alter table app.posts enable trigger fixed");
}

async function newcomer(): Promise<Student> {
  const number = ++count;
  const email = `talk-student-${number}@example.invalid`;
  return { browser: await registerFully(server, email), id: await idOf(server, email), name: `Panda ${number}` };
}
async function student(): Promise<Student> {
  const who = await newcomer();
  await read(communityProfileSchema, who.browser, "PUT /community/profile", { pseudonym: who.name, acceptedVersion: 1 });
  return who;
}
const threadLike = (changes: object = {}) => ({ id: randomUUID(), boardId: everyone, title: "How do you plan a week?", body: "I lose track by Wednesday.", tags: ["planning"], ...changes });
async function start({ browser }: { browser: Browser }, changes: object = {}): Promise<Thread> {
  await pass();
  return read(threadSchema, browser, "POST /community/threads", threadLike(changes));
}
const send = ({ browser }: { browser: Browser }, thread: { id: string }, body = "I use a list.", parentId: string | null = null) =>
  browser.send("POST /community/threads/[id]/replies", { id: randomUUID(), parentId, body }, { parts: { id: thread.id } });
async function answer(who: { browser: Browser }, thread: { id: string }, body?: string, parentId?: string): Promise<Post> {
  await pass();
  const response = await send(who, thread, body, parentId);
  expect(response.status, await response.clone().text()).toBe(201);
  return postSchema.parse(await response.json());
}
const open = ({ browser }: { browser: Browser }, thread: { id: string }) => browser.send("GET /community/threads/[id]", undefined, { id: thread.id });
const repliesOf = async ({ browser }: { browser: Browser }, thread: { id: string }, query = "") =>
  (await read(repliesResponseSchema, browser, "GET /community/threads/[id]/replies", undefined, { query, parts: { id: thread.id } })).items;
const feed = async ({ browser }: { browser: Browser }, query = "") => (await read(threadsResponseSchema, browser, "GET /community/threads", undefined, { query })).items;
const report = ({ browser }: { browser: Browser }, post: { id: string }, reason = "spam", note: string | null = null) =>
  browser.send("POST /community/posts/[id]/reports", { reason, note }, { parts: { id: post.id } });
const casesOf = async (query = "", person = support) => (await read(moderationCasesResponseSchema, person.browser, "GET /moderation-cases", undefined, { query })).items;
const readCase = ({ browser }: Staff, id: string) => read(moderationCaseSchema, browser, "GET /moderation-cases/[id]", undefined, { id });
const decide = async (person: Staff, id: string, action: ModerationAction, changes: object = {}) => {
  const { version } = await readCase(person, id);
  return person.browser.send("POST /moderation-cases/[id]/actions", { action, version, reason: null, note: "Looked at it", days: null, ...changes }, { parts: { id } });
};
const caseAbout = async (post: { id: string }, query = "") => {
  for (const { id } of await casesOf(`?limit=100${query}`)) if ((await readCase(support, id)).post.id === post.id) return id;
  throw new Error("no case");
};
const told = async ({ browser }: { browser: Browser }) => (await read(notificationsResponseSchema, browser, "GET /notifications", undefined, { query: "?locale=en" })).items.map(({ notice }) => notice);

describe("before the first post", () => {
  it("everyone can read, and nobody can write until the guidelines are published and accepted", async () => {
    const who = await newcomer();
    const { items } = await read(boardsResponseSchema, who.browser, "GET /community/boards");
    expect(items).toMatchObject([{ kind: "global", isMember: true, canPost: false }]);
    everyone = items[0]!.id;
    expect(await read(communityProfileSchema, who.browser, "GET /community/profile")).toEqual({
      pseudonym: null, canRenameFrom: null, guidelinesVersion: 0, acceptedVersion: 0, state: "active", until: null,
    });
    expect(await refusal(who.browser.send("PUT /community/profile", { pseudonym: "Panda", acceptedVersion: 1 }))).toBe("CONFLICT");
    const words = (text: string) => ({ en: text, "zh-HK": text });
    const { items: pages } = await read(contentListSchema, admin.browser, "GET /site-content/[kind]", undefined, { parts: { kind: "pages" }, query: "?limit=100" });
    const page = await saveItem(admin, "pages", pages.find(({ pageKey }) => pageKey === "community")!, { key: "community", title: words("Guidelines"), summary: words("Be kind"), body: { en: [{ kind: "paragraph", text: "Be kind" }], "zh-HK": [{ kind: "paragraph", text: "友善" }] } } as never);
    await actOnItem(admin, "pages", page, "publish", { publishAt: null });
    expect(await refusal(who.browser.send("POST /community/threads", threadLike()))).toBe("ACTION_FORBIDDEN");
  });

  it("a name is checked, is unique, and can change after 30 days", async () => {
    const [one, two] = [await newcomer(), await newcomer()];
    const save = ({ browser }: Student, pseudonym: string) => browser.send("PUT /community/profile", { pseudonym, acceptedVersion: 1 });
    for (const wrong of ["Site Admin", "9123 4567"]) expect(await refusal(save(one, wrong))).toBe("VALIDATION_FAILED, pseudonym INVALID_FORMAT");
    const both = await Promise.all([save(one, "Same Name"), save(two, "samename")]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 422]);
    const winner = both[0]!.ok ? one : two;
    expect((await save(winner, both[0]!.ok ? "Same Name" : "samename")).status).toBe(200);
    expect(await refusal(save(winner, "Another"))).toBe("ACTION_FORBIDDEN");
    await server.sql("update app.community_profiles set renamed_at = renamed_at - interval '30 days'");
    expect((await save(winner, "Another")).status).toBe(200);
  });

  it("nobody else gets in", async () => {
    expect(await refusal(new Browser().send("GET /community/threads"))).toBe("UNAUTHENTICATED");
    expect(await refusal(support.browser.send("GET /community/threads"))).toBe("ACTION_FORBIDDEN");
    const who = await newcomer();
    await server.sql("update app.site_settings set community_open = false");
    expect(await refusal(who.browser.send("GET /community/threads"))).toBe("FEATURE_UNAVAILABLE");
    await server.sql("update app.site_settings set community_open = true");
  });
});

describe("threads and replies", () => {
  it("are made once, are found, and show a name that is another mark for each reader", async () => {
    const [asker, one, two] = [await student(), await student(), await student()];
    const body = threadLike({ tags: ["planning", "time"] });
    const made = await Promise.all([1, 2].map(async () => threadSchema.parse(await (await asker.browser.send("POST /community/threads", body)).json())));
    expect(made[0]).toEqual(made[1]);
    const thread = made[0]!;
    expect(thread).toMatchObject({ author: { name: asker.name, role: "student", isMe: true }, mine: { isFollowed: true }, first: { body: body.body, actions: ["edit", "delete", "reply"] } });
    expect(await refusal(one.browser.send("POST /community/threads", { ...body, title: "Another title" }))).toBe("CONFLICT");
    const seen = await Promise.all([one, two].map(async (who) => threadSchema.parse(await (await open(who, thread)).json())));
    expect(seen[0]!.author).toMatchObject({ name: asker.name, isMe: false });
    expect(new Set([thread.author.id, ...seen.map(({ author }) => author.id)]).size).toBe(3);
    expect(JSON.stringify(seen)).not.toContain(asker.id);
    expect(seen[0]!.first.actions).toEqual(["report", "react", "reply"]);

    const first = await answer(one, thread);
    const second = await answer(two, thread, "Me too", first.id);
    expect((await repliesOf(asker, thread)).map(({ id, parentId }) => [id, parentId])).toEqual([[first.id, null], [second.id, first.id]]);
    for (const query of ["?tag=time", "?q=Wednesday", `?boardId=${everyone}&sort=active`, "?only=followed"]) expect((await feed(asker, query)).map(({ id }) => id)).toContain(thread.id);
    expect(await feed(asker, "?q=nothingLikeIt")).toEqual([]);
    expect((await feed(one, "?only=mine"))).toEqual([]);
    expect((await feed(asker))[0]).toMatchObject({ id: thread.id, replies: 2, excerpt: body.body });

    // Only one unread notification for each thread.
    expect(await told(asker)).toEqual([{ kind: "threadReply", threadId: thread.id, title: thread.title }]);
    const other = await start(asker);
    await pass();
    expect(await refusal(send(two, other, "x", first.id))).toBe("VALIDATION_FAILED, parentId INVALID_FORMAT");
    await expect(server.sql("insert into app.posts (id, thread_id, is_first, parent_id, author_id, body, state) values (gen_random_uuid(), $1, false, $2, $3, 'x', 'visible')", [other.id, first.id, two.id])).rejects.toMatchObject({ code: "23503" });
  });

  it("come in pages, the pinned one first", async () => {
    const who = await student();
    const own: string[] = [];
    for (let i = 0; i < 4; i += 1) own.push((await start(who, { tags: ["paging"] })).id);
    await server.sql("update app.threads set is_pinned = true where id = $1", [own[1]]);
    const seen: string[] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const page: { items: { id: string }[]; nextCursor: string | null } = await read(threadsResponseSchema, who.browser, "GET /community/threads", undefined, { query: `?tag=paging&limit=2${cursor && `&cursor=${cursor}`}` });
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    }
    expect(seen).toEqual([own[1], own[3], own[2], own[0]]);
  });

  it("have limits, also for several at once", async () => {
    const who = await student();
    const together = await Promise.all([1, 2, 3].map(() => who.browser.send("POST /community/threads", threadLike())));
    expect(together.map(({ status }) => status).sort()).toEqual([201, 429, 429]);
    for (let i = 0; i < 4; i += 1) await start(who);
    await pass();
    const refused = await who.browser.send("POST /community/threads", threadLike());
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(80_000);
    const board = await read(managedBoardSchema, admin.browser, "POST /managed-boards", {
      kind: "subject", title: { en: "Slow", "zh-HK": "慢" }, description: null, subject: "physics", slowModeSeconds: 600, isHeldFirst: false,
    });
    const other = await student();
    await start(other, { boardId: board.id });
    await pass();
    expect((await other.browser.send("POST /community/threads", threadLike({ boardId: board.id }))).status).toBe(429);
    expect((await other.browser.send("POST /community/threads", threadLike())).status).toBe(201);
  });

  it("can be changed and deleted by their author only, and keep earlier texts for the author", async () => {
    const [asker, other] = [await student(), await student()];
    const thread = await start(asker);
    const reply = await answer(other, thread, "My school is Example College");
    const child = await answer(asker, thread, "Thanks", reply.id);
    const edit = ({ browser }: Student, post: Post, changes: object = {}) =>
      browser.send("PUT /community/posts/[id]", { revision: post.revision, body: "Changed", title: null, tags: null, ...changes }, { id: post.id });
    expect(await refusal(edit(asker, reply))).toBe("NOT_FOUND");
    expect(await refusal(edit(other, reply, { title: "A new title", tags: [] }))).toBe("VALIDATION_FAILED, title INVALID_FORMAT");
    const changed = postSchema.parse(await (await edit(other, reply)).json());
    expect(changed).toMatchObject({ body: "Changed", revision: 2, editedAt: expect.any(String) });
    // Its reply was lost, and then an old one.
    expect((await edit(other, reply)).status).toBe(200);
    expect(await refusal(edit(other, reply, { body: "Different" }))).toBe("CONFLICT");
    const history = ({ browser }: { browser: Browser }) => browser.send("GET /community/posts/[id]/history", undefined, { parts: { id: reply.id } });
    expect(postHistoryResponseSchema.parse(await (await history(other)).json()).items.map(({ body }) => body)).toEqual(["Changed", "My school is Example College"]);
    for (const nobody of [asker, support]) expect(await refusal(history(nobody))).toBe("NOT_FOUND");

    const remove = ({ browser }: Student, revision = 2) => browser.send("DELETE /community/posts/[id]", undefined, { id: reply.id, query: `?revision=${revision}` });
    expect(await refusal(remove(asker))).toBe("NOT_FOUND");
    expect(await refusal(remove(other, 1))).toBe("CONFLICT");
    expect([(await remove(other)).status, (await remove(other)).status]).toEqual([204, 204]);
    expect(await repliesOf(asker, thread)).toMatchObject([{ id: reply.id, body: null, author: null, state: "deleted", actions: [] }, { id: child.id, body: "Thanks" }]);
    expect(await refusal(history(other))).toBe("NOT_FOUND");
    // Without its first post, the thread is gone.
    await asker.browser.send("DELETE /community/posts/[id]", undefined, { id: thread.first.id, query: "?revision=1" });
    for (const who of [asker, other]) expect(await refusal(open(who, thread))).toBe("NOT_FOUND");
    expect(await refusal(send(other, thread))).toBe("NOT_FOUND");

    const { runJobs } = await import("../../src/server/jobs/run");
    await server.sql("update app.posts set deleted_at = deleted_at - interval '31 days' where id = any ($1)", [[reply.id, thread.first.id]]);
    await runJobs();
    expect(await server.sql("select title, tags from app.threads where id = $1", [thread.id])).toEqual([{ title: "(deleted)", tags: [] }]);
    expect(await server.sql("select body, (select count(*)::integer from app.post_revisions where post_id = posts.id) as kept from app.posts where id = $1", [reply.id])).toEqual([{ body: null, kept: 0 }]);
  });

  it("can be helpful, answered, saved and muted", async () => {
    const [asker, helper] = [await student(), await student()];
    const thread = await start(asker);
    const reply = await answer(helper, thread);
    const helpful = ({ browser }: Student, post: Post, isHelpful = true) => browser.send("PUT /community/posts/[id]/helpful", { isHelpful }, { parts: { id: post.id } });
    expect(await refusal(helpful(helper, reply))).toBe("ACTION_FORBIDDEN");
    for (let i = 0; i < 2; i += 1) expect((await helpful(asker, reply)).status).toBe(204);
    const accept = ({ browser }: Student, postId: string | null) => browser.send("PUT /community/threads/[id]/answer", { postId }, { parts: { id: thread.id } });
    expect(await refusal(accept(helper, reply.id))).toBe("ACTION_FORBIDDEN");
    expect(await refusal(accept(asker, thread.first.id))).toBe("VALIDATION_FAILED, postId INVALID_FORMAT");
    expect(threadSchema.parse(await (await accept(asker, reply.id)).json())).toMatchObject({ isAnswered: true });
    expect(await repliesOf(asker, thread)).toMatchObject([{ helpful: 1, isHelpfulToMe: true, isAnswer: true }]);
    const mine = (marks: object) => asker.browser.send("PUT /community/threads/[id]/mine", { isSaved: true, isFollowed: true, isMuted: true, ...marks }, { parts: { id: thread.id } });
    expect((await mine({})).status).toBe(200);
    expect((await feed(asker, "?only=saved")).map(({ id }) => id)).toEqual([thread.id]);
    await server.sql("update app.notifications set read_at = now()");
    await answer(helper, thread);
    expect((await told(asker)).length).toBe(1);
  });
});

describe("boards", () => {
  it("of a course are for its students and its tutor, and apart from the feed", async () => {
    const [who, outsider] = [await student(), await student()];
    const course = await publishWith(tutor, admin, await startCourse(tutor, `talk-${++count}`));
    const { lineIds } = await giveCourse(server, who.id, course.id);
    await server.sql("delete from app.notifications where person_id = $1", [who.id]);
    const boards = async ({ browser }: { browser: Browser }) => (await read(boardsResponseSchema, browser, "GET /community/boards")).items;
    const board = (await boards(who)).find(({ courseId }) => courseId === course.id)!;
    expect(board).toMatchObject({ kind: "course", title: course.content.title, canPost: true });
    expect((await boards(outsider)).some(({ courseId }) => courseId === course.id)).toBe(false);
    const thread = await start(who, { boardId: board.id });
    expect((await feed(who)).map(({ id }) => id)).not.toContain(thread.id);
    expect((await feed(who, `?boardId=${board.id}`)).map(({ id }) => id)).toEqual([thread.id]);
    const requests = (browser: Browser) => [
      open({ browser }, thread), send({ browser }, thread), browser.send("GET /community/threads", undefined, { query: `?boardId=${board.id}` }),
      browser.send("GET /community/threads/[id]/replies", undefined, { parts: { id: thread.id } }), report({ browser }, thread.first),
      browser.send("PUT /community/threads/[id]/mine", { isSaved: true, isFollowed: true, isMuted: false }, { parts: { id: thread.id } }),
      browser.send("PUT /community/posts/[id]/helpful", { isHelpful: true }, { parts: { id: thread.first.id } }), browser.send("POST /community/threads", threadLike({ boardId: board.id })),
    ];
    for (const request of requests(outsider.browser)) expect(await refusal(request)).toBe("NOT_FOUND");

    // The tutor has a badge there, and sees nothing else.
    await read(communityProfileSchema, tutor.browser, "PUT /community/profile", { pseudonym: "Someone Kind", acceptedVersion: 1 });
    expect((await boards(tutor)).every(({ kind }) => kind === "course")).toBe(true);
    const reply = await answer(tutor, thread);
    expect(reply.author).toMatchObject({ role: "tutor", isMe: true });
    expect(await told(who)).toMatchObject([{ kind: "threadReply" }]);
    await takeCourse(server, lineIds[0]!);
    await pass();
    for (const request of requests(who.browser)) expect(await refusal(request)).toBe("NOT_FOUND");
    expect(await told(who)).toEqual([]);
  });

  it("of a group are for its members", async () => {
    const who = await student();
    const board = await read(managedBoardSchema, admin.browser, "POST /managed-boards", {
      kind: "group", title: { en: "Night owls", "zh-HK": "夜貓" }, description: { en: "For late", "zh-HK": "深夜" }, subject: null, slowModeSeconds: 0, isHeldFirst: true,
    });
    const find = async () => (await read(boardsResponseSchema, who.browser, "GET /community/boards")).items.find(({ id }) => id === board.id);
    expect(await find()).toMatchObject({ isMember: false, canPost: false });
    expect(await refusal(who.browser.send("GET /community/threads", undefined, { query: `?boardId=${board.id}` }))).toBe("NOT_FOUND");
    const join = (id: string, isMember: boolean) => who.browser.send("PUT /community/boards/[id]/membership", { isMember }, { parts: { id } });
    expect(await refusal(join(everyone, false))).toBe("ACTION_FORBIDDEN");
    expect((await join(board.id, true)).status).toBe(204);
    expect(await find()).toMatchObject({ isMember: true, canPost: true });
    // Every post waits there.
    expect(await start(who, { boardId: board.id })).toMatchObject({ state: "held" });
    expect((await join(board.id, false)).status).toBe(204);
    expect(await feed(who, "?only=mine")).toEqual([]);
  });

  it("are managed by a Super admin, with an old version refused", async () => {
    expect(await refusal(support.browser.send("GET /managed-boards"))).toBe("FORBIDDEN");
    const { items } = await read(managedBoardsResponseSchema, admin.browser, "GET /managed-boards", undefined, { query: "?limit=100" });
    const board = items.find(({ kind }) => kind === "global")!;
    const save = (changes: object) => admin.browser.send("PUT /managed-boards/[id]", { version: board.version, title: board.title, description: null, slowModeSeconds: 0, isHeldFirst: false, isOpen: false, ...changes }, { id: board.id });
    expect((await save({})).status).toBe(200);
    expect(await refusal(save({ isOpen: true }))).toBe("CONFLICT");
    const who = await student();
    expect(await refusal(who.browser.send("POST /community/threads", threadLike()))).toBe("ACTION_FORBIDDEN");
    expect((await feed(who)).length).toBeGreaterThan(0);
    expect((await save({ version: board.version + 1, isOpen: true })).status).toBe(200);
  });
});

describe("blocking", () => {
  it("hides both from each other, without telling anyone", async () => {
    const [one, two, third] = [await student(), await student(), await student()];
    const thread = await start(one);
    const reply = await answer(two, thread);
    const child = await answer(third, thread, "Good idea", reply.id);
    const mark = (await repliesOf(one, thread))[0]!.author!.id;
    const block = (who: Student, authorId: string, isBlocked = true) => who.browser.send("PUT /community/blocks/[authorId]", { isBlocked }, { parts: { authorId } });
    // The mark of one reader means nothing for another.
    expect(await refusal(block(third, mark))).toBe("NOT_FOUND");
    expect(await refusal(block(one, "x"))).toBe("NOT_FOUND");
    expect((await block(one, mark)).status).toBe(204);
    expect(await read(blocksResponseSchema, one.browser, "GET /community/blocks")).toMatchObject({ items: [{ authorId: mark, name: two.name }] });
    expect(await repliesOf(one, thread)).toMatchObject([{ id: reply.id, body: null, author: null, state: "removed" }, { id: child.id, body: "Good idea" }]);
    expect(await refusal(open(two, thread))).toBe("NOT_FOUND");
    expect((await repliesOf(third, thread)).map(({ body }) => body)).toEqual(["I use a list.", "Good idea"]);
    await server.sql("update app.notifications set read_at = now()");
    expect((await block(one, mark, false)).status).toBe(204);
    expect((await open(two, thread)).status).toBe(200);
  });
});

describe("looking after them", () => {
  it("holds what has contact details until a moderator lets it through", async () => {
    const [asker, other] = [await student(), await student()];
    const thread = await start(asker);
    const held = await answer(other, thread, "Call me on 9123 4567");
    expect(held).toMatchObject({ state: "held", actions: ["edit", "delete"] });
    expect(await repliesOf(asker, thread)).toEqual([]);
    expect(await told(asker)).toEqual([]);
    const id = await caseAbout(held);
    const found = await readCase(support, id);
    expect(found).toMatchObject({ kind: "held", reasons: ["personalDetails"], post: { body: "Call me on 9123 4567", before: [{ body: thread.first.body }] }, author: { name: other.name } });
    expect(JSON.stringify(found)).not.toContain(other.id);
    const both = await Promise.all([1, 2].map(() => support.browser.send("POST /moderation-cases/[id]/actions", { action: "approve", version: 1, reason: null, note: "Fine", days: null }, { parts: { id } })));
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await repliesOf(asker, thread)).toHaveLength(1);
    expect(await told(asker)).toMatchObject([{ kind: "threadReply" }]);
    // Adding a number later holds it again.
    const mine = await answer(asker, thread, "Nothing here");
    const edited = await asker.browser.send("PUT /community/posts/[id]", { revision: 1, body: "me@example.com", title: null, tags: null }, { id: mine.id });
    expect(postSchema.parse(await edited.json())).toMatchObject({ state: "held" });
    expect(await repliesOf(other, thread)).toHaveLength(1);
  });

  it("hides after three reports, and a decision can be appealed once, to someone else", async () => {
    const [author, ...reporters] = [await student(), await student(), await student(), await student()];
    const thread = await start(author);
    expect(await refusal(report(author, thread.first))).toBe("ACTION_FORBIDDEN");
    for (let i = 0; i < 2; i += 1) expect((await report(reporters[0]!, thread.first, "unsafe", "Please look")).status).toBe(204);
    expect((await open(author, thread)).status).toBe(200);
    expect((await casesOf())[0]).toMatchObject({ kind: "report", reports: 1, reasons: ["unsafe"] });
    await Promise.all(reporters.slice(1).map((who) => report(who, thread.first)));
    for (const who of reporters) expect(await refusal(open(who, thread))).toBe("NOT_FOUND");
    expect((await feed(reporters[0]!)).map(({ id }) => id)).not.toContain(thread.id);
    expect(threadSchema.parse(await (await open(author, thread)).json())).toMatchObject({ state: "hidden" });

    const id = await caseAbout(thread.first);
    expect(await readCase(support, id)).toMatchObject({ reports: 3, notes: [{ reason: "unsafe", note: "Please look" }, {}, {}], actions: ["dismiss", "hide", "remove", "limit", "suspend", "lock", "pin"] });
    expect(await refusal(decide(support, id, "hide"))).toBe("VALIDATION_FAILED, reason INVALID_FORMAT");
    expect((await decide(support, id, "hide", { reason: "spam" })).status).toBe(200);
    const { items } = await read(decisionsResponseSchema, author.browser, "GET /community/decisions");
    expect(items).toMatchObject([{ kind: "hide", reason: "spam", body: thread.first.body, appeal: "none", canAppealUntil: expect.any(String) }]);
    expect(await told(author)).toEqual([{ kind: "postDecided", decisionId: items[0]!.id }]);
    const appeal = ({ browser }: Student, message = "It is not spam") => browser.send("POST /community/decisions/[id]/appeal", { message }, { parts: { id: items[0]!.id } });
    expect(await refusal(appeal(reporters[0]!))).toBe("NOT_FOUND");
    expect(decisionSchema.parse(await (await appeal(author)).json())).toMatchObject({ appeal: "waiting", canAppealUntil: null });
    expect((await appeal(author)).status).toBe(200);
    expect(await refusal(appeal(author, "Again"))).toBe("ACTION_FORBIDDEN");

    const [asked] = await casesOf("?kind=appeal");
    expect(await readCase(support, asked!.id)).toMatchObject({ appeal: "It is not spam", actions: [] });
    expect(await refusal(decide(support, asked!.id, "overturn"))).toBe("ACTION_FORBIDDEN");
    expect((await decide(admin, asked!.id, "overturn")).status).toBe(200);
    expect((await open(reporters[0]!, thread)).status).toBe(200);
    expect(await read(decisionsResponseSchema, author.browser, "GET /community/decisions")).toMatchObject({ items: [{ appeal: "overturned" }] });
    expect(await server.sql("select action from app.audit_events where action like 'community.%' and record_id = any ($1::uuid[]) order by id", [[id, asked!.id]])).toHaveLength(2);
  });

  it("keeps a post away that was removed in one case while another was open", async () => {
    const [asker, other] = [await student(), await student()];
    const thread = await start(asker);
    const reply = await answer(other, thread, "Something unkind");
    expect((await report(asker, reply)).status).toBe(204);
    const reported = await caseAbout(reply, "&kind=report");
    const edited = await other.browser.send("PUT /community/posts/[id]", { revision: 1, body: "Call me on 9123 4567", title: null, tags: null }, { id: reply.id });
    expect(postSchema.parse(await edited.json())).toMatchObject({ state: "held" });
    const held = await caseAbout(reply, "&kind=held");
    const seen = await readCase(admin, held);
    expect(seen.actions).toContain("approve");

    const act = (person: Staff, id: string, action: ModerationAction, version: number) =>
      person.browser.send("POST /moderation-cases/[id]/actions", { action, version, reason: action === "remove" ? "spam" : null, note: "Looked at it", days: null }, { parts: { id } });
    expect((await act(support, reported, "remove", (await readCase(support, reported)).version)).status).toBe(200);
    // Whoever still has the other case open is told that it changed, and then finds it settled.
    expect(await refusal(act(admin, held, "approve", seen.version))).toBe("CONFLICT");
    const settled = await readCase(admin, held);
    expect(settled).toMatchObject({ state: "closed", history: [{ action: "remove", reason: "spam", note: "Looked at it" }] });
    expect(settled.actions).not.toContain("approve");
    expect(await refusal(act(admin, held, "approve", settled.version))).toBe("ACTION_FORBIDDEN");
    expect(await repliesOf(asker, thread)).toEqual([]);

    // The other way round, and with both at the same moment.
    const second = await answer(other, thread, "Also unkind");
    await report(asker, second);
    await other.browser.send("PUT /community/posts/[id]", { revision: 1, body: "Call me on 9123 4567", title: null, tags: null }, { id: second.id });
    const both = [await caseAbout(second, "&kind=held"), await caseAbout(second, "&kind=report")];
    const versions = await Promise.all(both.map(async (id) => (await readCase(support, id)).version));
    const replies = await Promise.all([act(support, both[0]!, "remove", versions[0]!), act(admin, both[1]!, "remove", versions[1]!)]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
    for (const id of both) expect(await readCase(support, id)).toMatchObject({ state: "closed" });
    expect((await read(decisionsResponseSchema, other.browser, "GET /community/decisions")).items).toHaveLength(2);
  });

  it("shows moderators the title that was reported, after it was changed", async () => {
    const [author, reporter] = [await student(), await student()];
    const thread = await start(author, { title: "Something unkind about you" });
    await report(reporter, thread.first);
    const edited = await author.browser.send("PUT /community/posts/[id]", { revision: 1, body: thread.first.body, title: "A quiet question", tags: [] }, { id: thread.first.id });
    expect(edited.status).toBe(200);
    const history = async (browser: Browser, id: string) => (await read(postHistoryResponseSchema, browser, "GET /community/posts/[id]/history", undefined, { parts: { id } })).items;
    for (const browser of [author.browser, support.browser]) expect((await history(browser, thread.first.id)).map(({ title }) => title)).toEqual(["A quiet question", "Something unkind about you"]);
    const reply = await answer(reporter, thread);
    expect((await history(reporter.browser, reply.id))[0]).not.toHaveProperty("title");
  });

  it("limits and suspends a person, and what they report then counts less", async () => {
    const [author, limited, a, b] = [await student(), await student(), await student(), await student()];
    const theirs = await start(limited);
    await report(author, theirs.first);
    const id = await caseAbout(theirs.first);
    expect((await decide(support, id, "limit", { reason: "spam", days: 7 })).status).toBe(200);
    expect(await read(communityProfileSchema, limited.browser, "GET /community/profile")).toMatchObject({ state: "limited", until: expect.any(String) });
    await start(limited);
    await start(limited);
    await pass();
    expect((await send(limited, theirs)).status).toBe(429);
    const thread = await start(author);
    for (const who of [limited, a, b]) await report(who, thread.first);
    expect((await open(a, thread)).status).toBe(200);
    expect((await decide(admin, id, "suspend", { reason: "bullying", days: 1 })).status).toBe(200);
    expect(await refusal(send(limited, thread))).toBe("ACTION_FORBIDDEN");
    expect((await open(limited, thread)).status).toBe(200);
    // Locking stops replies, and leaves the thread to read.
    const other = await caseAbout(thread.first);
    expect((await decide(support, other, "lock")).status).toBe(200);
    expect(await refusal(send(a, thread))).toBe("ACTION_FORBIDDEN");
    expect((await decide(support, other, "dismiss")).status).toBe(200);
    expect(await refusal(decide(support, other, "dismiss"))).toBe("ACTION_FORBIDDEN");
  });

  it("shows whose account it is only to a Super admin, and records each look", async () => {
    const author = await student();
    const held = await start(author, { body: "Write to me@example.com" });
    const id = await caseAbout(held.first);
    const reveal = (person: Staff) => person.browser.send("POST /moderation-cases/[id]/author", { reason: "Someone may be in danger" }, { parts: { id } });
    expect(await refusal(reveal(support))).toBe("FORBIDDEN");
    expect(await refusal(author.browser.send("GET /moderation-cases"))).toBe("FORBIDDEN");
    for (let i = 0; i < 2; i += 1) expect(revealAuthorResponseSchema.parse(await (await reveal(admin)).json())).toMatchObject({ learnerId: author.id, name: expect.any(String) });
    expect(await server.sql("select subject_id, reason from app.audit_events where action = 'community.authorSeen'")).toEqual(Array(2).fill({ subject_id: author.id, reason: "Someone may be in danger" }));
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '1 hour'");
    expect(await refusal(reveal(admin))).toBe("PASSWORD_REQUIRED");
  });
});
