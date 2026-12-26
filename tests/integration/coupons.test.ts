import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsResponseSchema } from "../../src/contracts/commerce";
import { couponSchema, couponsResponseSchema, type Coupon, type CouponSettings } from "../../src/contracts/commerce-staff";
import { readSimulatedMessages } from "../support/simulated-messages";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { coupon, inDays, paidOrder, publicBatch, publicCourse, publishRefundTerms, student as person, together } from "./order-records";
import { read, refusal, type Staff } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

const waiting = "waiting@example.invalid";
let server: TestServer;
let marketing: Staff;
let admin: Staff;
let finance: Staff;
let student: Browser;
let studentId: string;

beforeAll(async () => {
  server = await startServer();
  marketing = await staffMember(server, "coupon-marketing@example.invalid", "marketing");
  admin = await staffMember(server, "coupon-admin@example.invalid", "admin");
  finance = await staffMember(server, "coupon-finance@example.invalid", "finance", "support");
  student = await registerFully(server, waiting);
  studentId = await idOf(server, waiting);
  await publishRefundTerms(server);
});
afterAll(() => server?.stop());
beforeEach(async () => {
  for (const table of ["app.outbox", "app.notifications", "app.saved_courses", "app.waitlist_openings", "identity.sent_emails", "identity.attempts"]) {
    await server.sql(`delete from ${table}`);
  }
});

const settings = (changes: Partial<CouponSettings> = {}): CouponSettings => ({
  code: `TEST-${randomUUID().slice(0, 8).toUpperCase()}`,
  name: "Made-up coupon",
  discount: { kind: "percent", percent: 10 },
  startsAt: inDays(-1),
  endsAt: inDays(1),
  maximumUses: null,
  maximumUsesEach: 1,
  courseIds: null,
  worksOnBundles: true,
  isPaused: false,
  ...changes,
});
const create = (changes?: Partial<CouponSettings>, who = marketing, key?: string) => who.browser.send("POST /coupons", settings(changes), { key });
const made = async (changes?: Partial<CouponSettings>) => {
  const response = await create(changes);
  expect(response.status).toBe(201);
  return couponSchema.parse(await response.json());
};
function change(before: Coupon, changes: Partial<CouponSettings & { version: number }>, who = marketing) {
  const rest = Object.fromEntries(Object.entries(before).filter(([name]) => !["id", "state", "usedCount", "codeFixed"].includes(name)));
  return who.browser.send("PUT /coupons/[id]", { ...rest, ...changes }, { id: before.id });
}
const list = (query = "", who = marketing) => read(couponsResponseSchema, who.browser, "GET /coupons", undefined, { query });

describe("the coupon page", () => {
  it("makes a coupon once, and changes it with the version last read", async () => {
    const key = randomUUID();
    const body = settings({ discount: { kind: "amount", amountCents: 5_000 }, courseIds: [await publicCourse(server)], maximumUses: 20 });
    const send = () => read(couponSchema, marketing.browser, "POST /coupons", body, { key });
    const first = await send();
    expect(first).toEqual({ ...body, id: first.id, version: 1, state: "active", usedCount: 0, codeFixed: false });
    expect(await send()).toEqual(first);
    const second = couponSchema.parse(await (await change(first, { name: "Another name", courseIds: null }, admin)).json());
    expect(second).toEqual({ ...first, version: 2, name: "Another name", courseIds: null });
    expect(await refusal(change(first, { name: "Too late" }))).toBe("CONFLICT");
    const recorded = await server.sql<{ action: string; actor: string }>(
      "select action, actor_id as actor from app.audit_events where record_id = $1 order by id", [first.id],
    );
    expect(recorded).toEqual([{ action: "commerce.couponCreated", actor: marketing.id }, { action: "commerce.couponChanged", actor: admin.id }]);
  });

  it("refuses a code that exists, unknown courses, and dates or amounts that make no sense", async () => {
    const { code } = await made();
    expect(await refusal(create({ code }))).toBe("VALIDATION_FAILED, code ALREADY_USED");
    expect(await refusal(create({ code: code.toLowerCase() }))).toBe("VALIDATION_FAILED, code ALREADY_USED");
    expect(await refusal(change(await made(), { code }))).toBe("VALIDATION_FAILED, code ALREADY_USED");
    expect(await refusal(create({ courseIds: [await publicCourse(server), randomUUID()] }))).toBe("VALIDATION_FAILED, courseIds.1 INVALID_FORMAT");
    expect((await create({ startsAt: inDays(2) })).status).toBe(422);
    expect((await create({ discount: { kind: "percent", percent: 91 } })).status).toBe(422);
    expect((await create({ discount: { kind: "amount", amountCents: 0 } })).status).toBe(422);
  });

  it("lets only one of ten at once have a code", async () => {
    const { code } = settings();
    const replies = await Promise.all(Array.from({ length: 10 }, () => create({ code })));
    expect(replies.map(({ status }) => status).sort()).toEqual([201, ...Array.from({ length: 9 }, () => 422)]);
  });

  it("keeps a code that was used, and what was bought with it", async () => {
    const before = await made({ maximumUses: 1 });
    const buyer = await person(server);
    const order = await together(server, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `insert into app.orders (person_id, first_name, name_order, email, locale, subtotal_cents, discount_cents, refund_terms, request_key,
            request_fingerprint, pay_before, held_until, coupon_id, coupon_code)
          values ($1, 'Made Up', 'firstNameFirst', 'made-up@example.invalid', 'en', 63000, 6300, 1, $2, 'made-up',
            now() + interval '30 minutes', now() + interval '30 minutes', $3, $4) returning id`,
        [buyer, randomUUID(), before.id, before.code],
      );
      const id = rows[0]!.id;
      const line = await client.query<{ id: string }>(
        `insert into app.order_lines (order_id, position, course_id, course_number, title_en, title_zh, type, artwork, access_days, price_cents, discount_cents)
          values ($1, 1, $2, 1, 'Made up', '虛構', 'fullSyllabus', 'mathematics', 365, 63000, 6300) returning id, course_id`,
        [id, await publicCourse(server)],
      );
      await client.query("insert into app.order_courses (line_id, course_id, position, title_en, title_zh) select id, course_id, 1, 'Made up', '虛構' from app.order_lines where id = $1", [line.rows[0]!.id]);
      return id;
    });
    const used = (await list()).items.find(({ id }) => id === before.id)!;
    expect(used).toMatchObject({ state: "usedUp", usedCount: 1, codeFixed: true });
    expect(await refusal(change(used, { code: settings().code }))).toBe("CONFLICT");
    expect(couponSchema.parse(await (await change(used, { discount: { kind: "percent", percent: 50 }, maximumUses: 2 })).json())).toMatchObject({ state: "active", usedCount: 1 });
    expect(await server.sql("select discount_cents::int as discount, coupon_code as code from app.orders where id = $1", [order])).toEqual([{ discount: 6_300, code: before.code }]);
  });

  it("filters by state, newest first, in pages", async () => {
    await server.sql("delete from app.coupons where not exists (select from app.orders where coupon_id = coupons.id)");
    const paused = await made({ isPaused: true });
    const scheduled = await made({ startsAt: inDays(1), endsAt: inDays(2) });
    await coupon(server, "LONG-AGO", { startsAt: inDays(-3), endsAt: inDays(-2), isPaused: true });
    const active = await made();
    const codes = async (query: string) => (await list(query)).items.map(({ code }) => code);
    expect(await codes("?state=paused")).toEqual([paused.code]);
    expect(await codes("?state=scheduled")).toEqual([scheduled.code]);
    expect(await codes("?state=ended")).toEqual(["LONG-AGO"]);
    const first = await list("?limit=3");
    expect(first.items.map(({ code }) => code)).toEqual([active.code, "LONG-AGO", scheduled.code]);
    expect((await codes(`?limit=3&cursor=${first.nextCursor}`))[0]).toBe(paused.code);
  });

  it("is for Marketing and Super admins, with a recent proof", async () => {
    const before = await made();
    for (const browser of [finance.browser, student]) {
      expect(await refusal(browser.send("GET /coupons"))).toBe("FORBIDDEN");
      expect(await refusal(browser.send("POST /coupons", settings()))).toBe("FORBIDDEN");
      expect(await refusal(change(before, { isPaused: true }, { ...finance, browser }))).toBe("FORBIDDEN");
    }
    expect(await refusal(marketing.browser.send("PUT /coupons/[id]", { ...settings(), version: 1 }, { id: randomUUID() }))).toBe("NOT_FOUND");
    const late = await staffMember(server, "coupon-late@example.invalid", "marketing");
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '11 minutes' where user_id = $1", [late.id]);
    expect(await refusal(create({}, late))).toBe("PASSWORD_REQUIRED");
    expect(await refusal(change(before, { isPaused: true }, late))).toBe("PASSWORD_REQUIRED");
    expect((await list("", late)).items.find(({ id }) => id === before.id)).toEqual(before);
  });
});

describe("the waitlist", () => {
  const run = async () => (await import("../../src/server/jobs/run")).runJobs();
  const wait = (who: string, course: string, at = "now()") =>
    server.sql(`insert into app.saved_courses (person_id, list, course_id, saved_at) values ($1, 'waitlist', $2, ${at})`, [who, course]);
  const emailsAbout = async (course: string) => {
    const [{ slug }] = await server.sql<{ slug: string }>("select slug from app.courses where id = $1", [course]) as [{ slug: string }];
    return readSimulatedMessages(server.messages).filter((message) => "slug" in message && message.slug === slug);
  };
  /** A course whose one batch has this many places. */
  const withPlaces = async (places: number) => {
    const course = await publicCourse(server);
    return { course, batch: await publicBatch(server, course, { places }) };
  };
  const setPlaces = (batch: string, places: number) =>
    server.sql("update app.content_versions set content = jsonb_set(content, '{places}', to_jsonb($2::int)) where item_id = $1", [batch, places]);

  /** The batch is full, because one student bought its only place. */
  async function full() {
    const { course, batch } = await withPlaces(1);
    const { lineIds } = await paidOrder(server, await person(server), [{ course, startsAt: new Date(inDays(11)) }]);
    // The arranged order has a batch of its own, so it is moved to this one.
    await together(server, async (client) => {
      await client.query("set local session_replication_role = replica");
      await client.query("update app.order_courses set batch_id = $2 where line_id = $1", [lineIds[0], batch]);
    });
    return { course, batch };
  }

  it("hears once when a course opens, and again only after it was full", async () => {
    const { course, batch } = await full();
    expect((await student.send("PUT /waitlist/[id]", undefined, { id: course })).status).toBe(204);
    await run();
    expect(await emailsAbout(course)).toEqual([]);

    await setPlaces(batch, 2);
    await Promise.all([run(), run(), run()]);
    await run();
    expect(await emailsAbout(course)).toMatchObject([{ kind: "enrolmentOpen", to: waiting, language: "en", title: expect.any(String) as string }]);
    const { items } = await read(notificationsResponseSchema, student, "GET /notifications", undefined, { query: "?locale=zh-HK" });
    expect(items).toMatchObject([{ notice: { kind: "enrolmentOpen", slug: `course-${course}` } }]);
    expect((items[0]!.notice as { title: string }).title).toMatch(/\p{Script=Han}/u);

    await setPlaces(batch, 1);
    await run();
    await setPlaces(batch, 3);
    await run();
    expect(await emailsAbout(course)).toHaveLength(2);
  });

  it("notices an opening after the last batch closed by itself", async () => {
    const { course, batch } = await withPlaces(5);
    await wait(studentId, course);
    await run();
    expect(await emailsAbout(course)).toHaveLength(1);
    // Enrolment ended while nothing happened. Then staff publish another batch.
    await server.sql("update app.content_versions set content = jsonb_set(content, '{enrolmentClosesAt}', to_jsonb($2::text)) where item_id = $1", [batch, inDays(-1)]);
    await server.sql("update app.waitlist_openings set closes_at = now() - interval '1 day' where course_id = $1", [course]);
    await publicBatch(server, course);
    await run();
    expect(await emailsAbout(course)).toHaveLength(2);
  });

  it("tells nobody who left, who has the course, or whose course closed again before the email went", async () => {
    const { course, batch } = await withPlaces(5);
    const [left, owner] = [await person(server), await person(server)];
    await paidOrder(server, owner, [{ course }]);
    await wait(studentId, course);
    await wait(left, course);
    await wait(owner, course);
    const { jobsDatabase } = await import("../../src/server/database/access");
    const { sql } = await import("kysely");
    const tell = async () => (await sql<{ count: number }>`select app.tell_waitlist(true) as count`.execute(jobsDatabase())).rows[0]!.count;
    expect(await tell()).toBe(2);
    expect(await tell()).toBe(0);
    await server.sql("delete from app.saved_courses where person_id = $1", [left]);
    await run();
    expect((await emailsAbout(course)).map(({ to }) => to)).toEqual([waiting]);

    await wait(left, course);
    expect(await tell()).toBe(0);
    await setPlaces(batch, 0);
    await run();
    await setPlaces(batch, 5);
    expect(await tell()).toBe(2);
    await setPlaces(batch, 0);
    await run();
    expect(await emailsAbout(course)).toHaveLength(1);
    expect(await server.sql("select id from app.outbox where done_at is null")).toEqual([]);
  });

  it("does not open for a course that is hidden", async () => {
    const course = await publicCourse(server);
    await wait(studentId, course);
    await server.sql("update app.courses set archived = true where id = $1", [course]);
    await run();
    expect(await emailsAbout(course)).toEqual([]);
  });

  it("goes to whoever has waited longest first, after everything else, and stops at a quarter of the day's emails", async () => {
    const { course } = await withPlaces(50);
    const people = [];
    for (let count = 0; count < 4; count += 1) {
      const id = await person(server);
      await wait(id, course, `now() - interval '${count} hours'`);
      people.unshift(`${id}@example.invalid`);
    }
    // 280 a day, so a quarter is 70.
    await server.sql("insert into identity.sent_emails (sent_at) select now() - interval '23 hours' from generate_series(1, 68)");
    await run();
    expect((await emailsAbout(course)).map(({ to }) => to)).toEqual(people.slice(0, 2));
    // An order's email still goes, although the waitlist has to stop.
    await paidOrder(server, studentId, [{ course: await publicCourse(server) }]);
    await run();
    expect(await server.sql("select kind, attempts, done_at is not null as done from app.outbox order by kind, done_at is null")).toEqual([
      { kind: "enrolmentOpen", attempts: 1, done: true },
      { kind: "enrolmentOpen", attempts: 1, done: true },
      { kind: "enrolmentOpen", attempts: 0, done: false },
      { kind: "enrolmentOpen", attempts: 0, done: false },
      { kind: "orderPaid", attempts: 1, done: true },
    ]);
    await server.sql("delete from identity.sent_emails");
    await server.sql("update app.outbox set due_at = clock_timestamp()");
    await run();
    expect(await emailsAbout(course)).toHaveLength(4);
  });

  it("wakes the server when a planned batch appears, but only while someone waits", async () => {
    await vi.waitFor(async () => expect(await server.sql("select id from app.outbox where done_at is null")).toEqual([]));
    await server.sql("update app.job_clock set wake_at = null, compared_at = now()");
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course);
    await server.sql("update app.content_versions set public_from = now() + interval '1 hour' where item_id = $1", [batch]);
    const plan = async () => (await server.sql<{ seconds: number | null }>("select app.plan_wake('1 minute', '24 hours') as seconds"))[0]!.seconds;
    expect(await plan()).not.toBeLessThan(80_000);
    await wait(studentId, course);
    expect(await plan()).toBeGreaterThan(3_500);
    expect(await plan()).toBeNull();
  });
});
