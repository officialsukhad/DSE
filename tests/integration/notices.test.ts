import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { announcementSchema, managedAnnouncementSchema, managedAnnouncementsResponseSchema, type ManagedAnnouncement } from "../../src/contracts/campaigns";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import { emailDeliveriesResponseSchema, notificationPreferencesSchema, preferencesSchema, type NotificationPreferences } from "../../src/contracts/requests";
import { readSimulatedMessages } from "../support/simulated-messages";
import { repliesDone, run } from "./background";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { giveCourse, names, startCourse } from "./learning-records";
import { publicCourse } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let marketing: Staff;
let tutor: Staff;
let other: Staff;
let content: Staff;
let students: { browser: Browser; id: string; email: string }[];
let course: string;

beforeAll(async () => {
  server = await startServer();
  [admin, marketing, tutor, other, content] = [
    await staffMember(server, "notice-admin@example.invalid", "admin"), await staffMember(server, "notice-marketing@example.invalid", "marketing"),
    await staffMember(server, "notice-tutor@example.invalid", "tutor"), await staffMember(server, "notice-other@example.invalid", "tutor"),
    await staffMember(server, "notice-content@example.invalid", "content"),
  ];
  students = [];
  for (const name of ["one", "two", "three"]) {
    const email = `notice-${name}@example.invalid`;
    students.push({ browser: await registerFully(server, email), id: await idOf(server, email), email });
  }
  course = (await startCourse(tutor, "notice-course")).id;
  for (const { id } of students.slice(0, 2)) await giveCourse(server, id, await courseFor());
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await refreshProof(server);
  await server.sql("delete from app.outbox");
  await server.sql("delete from app.notifications");
  await server.sql("delete from app.notice_preferences");
  await server.sql("delete from identity.sent_emails");
});

/** An order needs a course that visitors see. */
async function courseFor(): Promise<string> {
  const id = await publicCourse(server);
  await server.sql("update app.courses set owner_id = $1 where id = $2", [tutor.id, id]);
  course = id;
  return id;
}

const emails = (to: string) => readSimulatedMessages(server.messages, to).filter(({ kind }) => ["announcement", "policyChange", "communityReply", "dataRequestAnswered"].includes(kind));
const words = { en: "Bring a calculator.\nSee you there.", "zh-HK": "請帶計算機。" };
const body = (changes: object = {}) => ({ title: names("Saturday"), words, audience: { kind: "students" }, target: { kind: "none" }, isMarketing: false, alsoEmail: false, ...changes });
const post = ({ browser }: Staff, changes: object = {}) => browser.send("POST /managed-announcements", body(changes));
const create = async (staff: Staff, changes: object = {}) => {
  const reply = await post(staff, changes);
  expect(reply.status, await reply.clone().text()).toBe(201);
  return managedAnnouncementSchema.parse(await reply.json());
};
const send = ({ browser }: Staff, { id, version }: Pick<ManagedAnnouncement, "id" | "version">, action = "send", sendAt: string | null = null, options = {}) =>
  browser.send("POST /managed-announcements/[id]/actions", { action, version, sendAt }, { parts: { id }, ...options });
const done = async (reply: Promise<Response>) => {
  const response = await reply;
  expect(response.status, await response.clone().text()).toBe(200);
  return managedAnnouncementSchema.parse(await response.json());
};
const notices = async (browser: Browser) => read(notificationsResponseSchema, browser, "GET /notifications", undefined, { query: "?locale=en" });
const agree = (browser: Browser, marketingConsent: boolean) =>
  browser.send("PUT /account/marketing-consent", { marketingConsent, marketingShown: { wording: "account-1", language: "en" } });
const chosen = (browser: Browser) => read(notificationPreferencesSchema, browser, "GET /account/notification-preferences");
const choose = async (browser: Browser, groups: object[], quiet: NotificationPreferences["quiet"] = null) =>
  browser.send("PUT /account/notification-preferences", { version: (await chosen(browser)).version, groups, quiet });

describe("what a person chooses", () => {
  it("is saved for the account, and only a student has the part about school", async () => {
    const { browser } = students[0]!;
    const start = await read(preferencesSchema, browser, "GET /account/preferences");
    expect(start).toMatchObject({ version: 0, avatar: "none", academic: { examYear: null, subjects: [] } });
    const next = { ...start, avatar: "star", academic: { examYear: 2028, form: "s5", subjects: ["mathematics", "physics"] } };
    const saved = await read(preferencesSchema, browser, "PUT /account/preferences", next);
    expect(saved).toEqual({ ...next, version: 1 });
    // The first reply may have been lost.
    expect(await read(preferencesSchema, browser, "PUT /account/preferences", next)).toEqual(saved);
    expect(await refusal(browser.send("PUT /account/preferences", { ...next, avatar: "book" }))).toBe("CONFLICT");
    expect(await refusal(browser.send("PUT /account/preferences", { ...saved, academic: { ...next.academic, subjects: ["made-up"] } }))).toBe("VALIDATION_FAILED, academic.subjects.0 INVALID_FORMAT");
    expect(await refusal(tutor.browser.send("PUT /account/preferences", next))).toBe("VALIDATION_FAILED, academic INVALID_FORMAT");
    expect((await read(preferencesSchema, students[1]!.browser, "GET /account/preferences")).version).toBe(0);
  });

  it("decides which notices come, and marketing follows the consent alone", async () => {
    const { browser } = students[0]!;
    const start = await chosen(browser);
    expect(start.groups.map(({ group, onSite, byEmail }) => [group, onSite, byEmail])).toEqual([["learning", true, false], ["community", true, false], ["announcements", true, true], ["reminders", true, false], ["marketing", false, false]]);
    expect(start.groups.filter(({ canEmail }) => !canEmail).map(({ group }) => group)).toEqual(["learning"]);
    expect(await refusal(choose(browser, [{ group: "learning", onSite: true, byEmail: true }]))).toBe("VALIDATION_FAILED, groups.0.byEmail INVALID_FORMAT");
    expect(await refusal(choose(browser, [{ group: "marketing", onSite: true, byEmail: true }]))).toContain("groups.0.group");
    expect(await refusal(choose(browser, [], { from: "22:00", to: "22:00" }))).toBe("VALIDATION_FAILED, quiet.to INVALID_FORMAT");
    await agree(browser, true);
    expect((await chosen(browser)).groups.at(-1)).toMatchObject({ onSite: true, byEmail: true });
    await agree(browser, false);
    expect((await choose(browser, [{ group: "announcements", onSite: false, byEmail: false }])).status).toBe(200);
    await done(send(admin, await create(admin)));
    expect((await notices(browser)).items).toEqual([]);
    expect((await notices(students[1]!.browser)).items).toHaveLength(1);
  });
});

describe("an announcement", () => {
  it("reaches each person once, in the language of the page, and disappears when it is withdrawn", async () => {
    const draft = await create(admin, { title: names("Mock week") });
    expect(draft).toMatchObject({ state: "draft", reaches: 3, read: 0, actions: ["send", "schedule"] });
    const key = randomUUID();
    const sent = await done(send(admin, draft, "send", null, { key }));
    expect(await done(send(admin, draft, "send", null, { key }))).toMatchObject({ version: sent.version });
    expect(await refusal(send(admin, draft))).toBe("CONFLICT");
    const { items, unreadCount } = await notices(students[0]!.browser);
    expect(unreadCount).toBe(1);
    expect(items).toMatchObject([{ notice: { kind: "announcement", announcementId: draft.id, title: "Mock week" } }]);
    const opened = await read(announcementSchema, students[0]!.browser, "GET /announcements/[id]", undefined, { id: draft.id, query: "?locale=zh-HK" });
    expect(opened).toMatchObject({ title: names("Mock week")["zh-HK"], words: words["zh-HK"], courseTitle: null });
    expect((await notices(students[0]!.browser)).unreadCount).toBe(0);
    expect(await refusal(tutor.browser.send("GET /announcements/[id]", undefined, { id: draft.id, query: "?locale=en" }))).toBe("NOT_FOUND");
    const now = await read(managedAnnouncementsResponseSchema, admin.browser, "GET /managed-announcements", undefined, { query: "?state=sent" });
    expect(now.items.find(({ id }) => id === draft.id)).toMatchObject({ reaches: 3, read: 1, actions: ["withdraw"] });
    expect(await refusal(admin.browser.send("PUT /managed-announcements/[id]", { ...body(), version: sent.version }, { id: draft.id }))).toBe("ACTION_FORBIDDEN");
    await done(send(admin, sent, "withdraw"));
    expect((await notices(students[1]!.browser)).items).toEqual([]);
    expect(await refusal(students[0]!.browser.send("GET /announcements/[id]", undefined, { id: draft.id, query: "?locale=en" }))).toBe("NOT_FOUND");
  });

  it("of a tutor goes only to their own course, and nobody else handles it", async () => {
    const about = { audience: { kind: "course", courseId: course } };
    expect(await refusal(post(other, about))).toBe("VALIDATION_FAILED, audience.courseId INVALID_FORMAT");
    expect(await refusal(post(tutor))).toBe("VALIDATION_FAILED, audience INVALID_FORMAT");
    expect(await refusal(post(marketing, { audience: { kind: "staff", workspaces: ["tutor"] } }))).toBe("VALIDATION_FAILED, audience INVALID_FORMAT");
    expect(await refusal(post(content))).toBe("FORBIDDEN");
    const draft = await create(tutor, about);
    expect(draft.reaches).toBe(1);
    expect(await refusal(send(other, draft))).toBe("NOT_FOUND");
    expect(await refusal(send(marketing, draft))).toBe("NOT_FOUND");
    await done(send(tutor, draft));
    expect((await notices(students[1]!.browser)).items).toHaveLength(1);
    expect((await notices(students[0]!.browser)).items).toHaveLength(0);
    const opened = await read(announcementSchema, students[1]!.browser, "GET /announcements/[id]", undefined, { id: draft.id, query: "?locale=en" });
    expect(opened.courseTitle).toEqual(expect.any(String));
  });

  it("that is marketing reaches only people who agreed", async () => {
    await agree(students[2]!.browser, true);
    const draft = await create(marketing, { isMarketing: true, alsoEmail: true });
    expect(draft.reaches).toBe(1);
    await done(send(marketing, draft));
    expect((await notices(students[2]!.browser)).items).toHaveLength(1);
    expect((await notices(students[1]!.browser)).items).toHaveLength(0);
    await repliesDone(); // Sending it woke the jobs, and that email has to be there before it is counted.
    // Whoever takes the consent back before the email goes out gets none.
    await server.sql("update app.outbox set done_at = null, held = false, due_at = now() + interval '1 hour'");
    const before = emails(students[2]!.email).length;
    await agree(students[2]!.browser, false);
    await server.sql("update app.outbox set due_at = now()");
    await run();
    expect(emails(students[2]!.email)).toHaveLength(before);
    const { items } = await read(emailDeliveriesResponseSchema, admin.browser, "GET /email-deliveries");
    expect(items).toMatchObject([{ kind: "announcement", state: "notWanted", personId: students[2]!.id, sentAt: null }]);
    expect(await refusal(marketing.browser.send("GET /email-deliveries"))).toBe("FORBIDDEN");
  });

  it("goes out at its time, once, also when two jobs run", async () => {
    const draft = await create(admin);
    expect(await refusal(send(admin, draft, "schedule", new Date(Date.now() - 1000).toISOString()))).toBe("VALIDATION_FAILED, sendAt INVALID_FORMAT");
    const planned = await done(send(admin, draft, "schedule", new Date(Date.now() + 3_600_000).toISOString()));
    expect(planned.state).toBe("scheduled");
    await run();
    expect((await notices(students[0]!.browser)).items).toEqual([]);
    await server.sql("update app.announcements set send_at = now() where id = $1", [draft.id]);
    await Promise.all([run(), run()]);
    expect((await notices(students[0]!.browser)).items).toHaveLength(1);
    // One that is only planned goes back to its author.
    const next = await done(send(admin, await create(admin), "schedule", new Date(Date.now() + 3_600_000).toISOString()));
    expect((await done(send(admin, next, "withdraw"))).state).toBe("draft");
  });

  it("is refused when its page is not public, or when there is no room for its emails", async () => {
    expect(await refusal(send(admin, await create(admin, { target: { kind: "course", slug: "not-there" } })))).toBe("VALIDATION_FAILED, target INVALID_FORMAT");
    vi.stubEnv("EMAIL_DAILY_LIMIT", "8");
    try {
      expect(await refusal(send(admin, await create(admin, { alsoEmail: true })))).toBe("VALIDATION_FAILED, alsoEmail INVALID_FORMAT");
    } finally {
      vi.stubEnv("EMAIL_DAILY_LIMIT", undefined);
    }
  });
});

describe("emails", () => {
  it("wait for the end of the quiet hours, while the notice is there at once", async () => {
    const { browser, email, id } = students[0]!;
    const clock = (hours: number) => new Date(Date.now() + (8 + hours) * 3_600_000).toISOString().slice(11, 16);
    expect((await choose(browser, [], { from: clock(-1), to: clock(1) })).status).toBe(200);
    const before = emails(email).length;
    await done(send(admin, await create(admin, { alsoEmail: true })));
    await run();
    expect((await notices(browser)).items).toHaveLength(1);
    expect(emails(email)).toHaveLength(before);
    const waiting = () => server.sql<{ minutes: number }>("select extract(epoch from due_at - now())::int / 60 as minutes from app.outbox where held");
    // The reply also woke the jobs, and those may hold it.
    await expect.poll(waiting).toHaveLength(1);
    const held = await waiting();
    expect(held[0]!.minutes).toBeGreaterThan(55);
    const { items } = await read(emailDeliveriesResponseSchema, admin.browser, "GET /email-deliveries", undefined, { query: "?state=held" });
    expect(items).toMatchObject([{ personId: id, state: "held" }]);
    await choose(browser, [], null);
    await server.sql("update app.outbox set due_at = now()");
    await run();
    await expect.poll(() => emails(email)).toHaveLength(before + 1);
    expect(emails(email).at(-1)).toMatchObject({ kind: "announcement", isMarketing: false, title: "Saturday" });
    // The words are only on the site.
    expect(JSON.stringify(emails(email))).not.toContain("calculator");
  });
});
