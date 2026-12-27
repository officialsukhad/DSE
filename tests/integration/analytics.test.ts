import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { analyticsAreas, analyticsSchema, type Analytics } from "../../src/contracts/operations";
import { registerFully, startServer, type Browser, type TestServer } from "./browser";
import { coupon, paidOrder, publicCourse, student, together } from "./order-records";
import { read, refreshProof, refusal, type Staff } from "./publishing-people";
import { staffMember } from "./staff-people";

let server: TestServer;
let admin: Staff;
let marketing: Staff;
let support: Staff;
let learner: Browser;

beforeAll(async () => {
  server = await startServer();
  [admin, marketing, support] = [
    await staffMember(server, "analytics-admin@example.invalid", "admin"), await staffMember(server, "analytics-marketing@example.invalid", "marketing"), await staffMember(server, "analytics-support@example.invalid", "support"),
  ];
  learner = await registerFully(server, "analytics-student@example.invalid");
});
afterAll(() => server?.stop());
beforeEach(() => refreshProof(server));

const day = (offset = 0) => new Date(Date.now() + 8 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const see = (area: string, { browser }: Staff = admin, [from, to] = [day(-6), day()]) => read(analyticsSchema, browser, "GET /analytics", undefined, { query: `?area=${area}&from=${from}&to=${to}` });
const of = ({ figures }: Analytics, key: string) => figures.find((figure) => figure.key === key)!;
const students = (count: number) => Promise.all(Array.from({ length: count }, () => student(server)));
/** Opened a lesson this many days ago. The first ones finished it. */
async function open(course: string, people: string[], daysAgo: number, done = 0) {
  await server.sql(
    `insert into app.lesson_progress (person_id, lesson_id, course_id, opened_at, last_at, done_at)
      select person, gen_random_uuid(), $2, now() - make_interval(days => $3), now() - make_interval(days => $3), case when place <= $4 then now() end from unnest($1::uuid[]) with ordinality people (person, place)`,
    [people, course, daysAgo, done],
  );
}

describe("the figures of the site", () => {
  it("are each area's own", async () => {
    for (const area of analyticsAreas) {
      const seen = await see(area);
      expect(seen.figures.length).toBeGreaterThan(1);
      for (const { browser } of [marketing, support]) {
        const answer = browser.send("GET /analytics", undefined, { query: `?area=${area}&from=${day()}&to=${day()}` });
        if (browser === (area === "marketing" ? marketing : area === "support" ? support : admin).browser) expect((await answer).status).toBe(200);
        else expect(await refusal(answer)).toBe("FORBIDDEN");
      }
    }
    expect(await refusal(learner.send("GET /analytics", undefined, { query: `?area=overview&from=${day()}&to=${day()}` }))).toBe("FORBIDDEN");
    expect(await refusal(admin.browser.send("GET /analytics", undefined, { query: `?area=overview&from=${day()}&to=${day(-1)}` }))).toContain("VALIDATION_FAILED");
  });

  it("agree with the ledger, and never say how many bought a course that few students bought", async () => {
    const [popular, quiet] = [await publicCourse(server), await publicCourse(server)];
    const people = await students(5);
    for (const person of people) await paidOrder(server, person, [{ course: popular, price: 10_000, discount: 1_000 }]);
    for (const person of people.slice(0, 4)) await paidOrder(server, person, [{ course: quiet, price: 5_000 }]);
    const seen = await see("sales");
    const [ledger] = await server.sql<{ cents: string }>("select sum(amount_cents) as cents from app.ledger_entries where kind = 'payment'");
    expect(of(seen, "revenueCents")).toMatchObject({ value: Number(ledger!.cents), before: 0, of: null });
    expect(of(seen, "ordersPaid").value).toBe(9);
    expect(of(seen, "ordersPaid").days.map(({ value }) => value)).toEqual([0, 0, 0, 0, 0, 0, 9]);
    // Of the other it says only that there were a few.
    expect(seen.courses).toEqual([
      { courseId: popular, title: expect.anything(), sold: 5, revenueCents: 45_000, completion: null },
      { courseId: quiet, title: expect.anything(), sold: null, revenueCents: null, completion: null },
    ]);
    // Nine are too few for a share, and twenty are enough.
    expect(of(seen, "paymentSuccess")).toMatchObject({ value: null, of: 9 });
    const more = await students(11);
    for (const person of more) await paidOrder(server, person, [{ course: popular }]);
    expect(of(await see("sales"), "refundRate")).toMatchObject({ value: 0, of: 20 });
    expect(of(await see("sales"), "paymentSuccess")).toMatchObject({ value: 100, of: 20 });
  });

  it("count people once, and compare with the days before", async () => {
    const course = await publicCourse(server);
    const people = await students(20);
    const from = await see("learning");
    await open(course, people, 0, 5);
    await open(course, people.slice(0, 3), 1);
    await open(course, people, 8);
    const seen = await see("learning");
    expect(of(seen, "activeStudents")).toMatchObject({ value: of(from, "activeStudents").value! + 20, before: 20 });
    expect(of(seen, "activeStudents").days.at(-2)!.value).toBe(3);
    expect(of(seen, "returningStudents")).toEqual({ key: "returningStudents", value: 100, before: null, of: 20, days: [] });
    expect(of(seen, "lessonCompletion")).toMatchObject({ value: 21.7, of: 23 });
    expect(seen.courses).toContainEqual({ courseId: course, title: expect.anything(), sold: 0, revenueCents: 0, completion: 21.7 });
  });

  it("have showings, coupons and the waitlist for Marketing, and tickets for Support", async () => {
    const course = await publicCourse(server);
    const people = await students(3);
    await server.sql("insert into app.saved_courses (person_id, list, course_id) select unnest($1::uuid[]), 'waitlist', $2", [people, course]);
    await coupon(server, "MADEUP-10");
    await together(server, async (client) => {
      await client.query("insert into app.campaigns (id, name, starts_at, audience, shows_per_day) values ('00000000-0000-4000-8000-000000000001', 'Made up', now(), $1, 1)", [{}]);
      await client.query(`insert into app.banners (campaign_id, place, priority, title, words, button, target) values ('00000000-0000-4000-8000-000000000001', 'strip', 1, '{}', '{}', '{}', '{}')`);
      await client.query("update app.banners set shown = shown + 1");
      await client.query("update app.banners set shown = shown + 1");
      await client.query("update app.banners set pressed = pressed + 1");
    });
    const seen = await see("marketing", marketing);
    expect([of(seen, "waitlist").value, of(seen, "bannerShown").value, of(seen, "bannerPressed").value, seen.courses]).toEqual([3, 2, 1, []]);
    expect(of(seen, "newStudents").value).toBeGreaterThanOrEqual(4);
    expect((await see("support", support)).figures).toMatchObject([{ key: "openTickets", value: 0 }, { key: "firstAnswerMinutes", value: null, days: Array(7).fill({ value: null }) }]);
  });

  it("can be taken out as a file, with the areas of that person only", async () => {
    const send = async (staff: Staff) => (await staff.browser.send("POST /exports", { kind: "analytics", from: day(-1), to: day(), courseId: null, reason: "Made up" })).text();
    const areas = (text: string) => new Set(text.trim().split("\r\n").slice(1).map((line) => line.split(",")[0]));
    expect(areas(await send(marketing))).toEqual(new Set(["marketing"]));
    expect(areas(await send(admin))).toEqual(new Set(analyticsAreas));
  });
});
