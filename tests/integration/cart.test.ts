import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cartSchema, courseEnrolmentSchema, type Cart } from "../../src/contracts/commerce";
import { exampleCart } from "../support/commerce-examples";
import { Browser, registerFully, startServer, type TestServer } from "./browser";
import { addPayment, coupon, inDays, pay, publicBatch, publicCourse, publishRefundTerms, student, together, type CouponChanges } from "./order-records";
import { read, refusal } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

let server: TestServer;
/** The web app's own login, with enough connections for twenty people at once. */
let pool: Pool;
let browser: Browser;
let person: string;
const query = "?locale=en";

beforeAll(async () => {
  server = await startServer();
  pool = new Pool({ connectionString: server.database.runtime.href, max: 20 });
  await publishRefundTerms(server);
  browser = await registerFully(server, "cart@example.invalid");
  person = await idOf(server, "cart@example.invalid");
});
afterAll(async () => {
  await pool?.end();
  await server?.stop();
});
beforeEach(async () => {
  await server.sql("delete from app.cart_items");
  await server.sql("delete from app.cart_coupons");
  await server.sql("delete from identity.attempts");
});

const cart = (locale = "en") => read(cartSchema, browser, "GET /cart", undefined, { query: `?locale=${locale}` });
const put = (course: string, body: object = {}) =>
  browser.send("PUT /cart/items/[id]", { list: "items", batches: [], ...body }, { id: course, query });
const add = async (course: string, body: object = {}): Promise<Cart> => {
  const response = await put(course, body);
  expect(response.status).toBe(200);
  return cartSchema.parse(await response.json());
};
const tryCode = (code: string) => read(cartSchema, browser, "PUT /cart/coupon", { code }, { query });
let codes = 0;
const newCoupon = async (changes?: CouponChanges) => {
  const code = `MADE-UP-${++codes}`;
  await coupon(server, code, changes);
  return code;
};
/** The next version of a course, public at once. */
const change = (course: string, content: object) =>
  server.sql(
    `insert into app.course_versions (course_id, number, state, public_from, content, editors)
      select course_id, number + 1, 'published', now(), content || $2::jsonb, '{}' from app.course_versions
      where course_id = $1 order by number desc limit 1`,
    [course, content],
  );
const price = (amountCents: number) => ({ price: { amountCents, currency: "HKD" as const } });
const enrolment = async (course: string) =>
  read(courseEnrolmentSchema, new Browser(), "GET /courses/[slug]/enrolment", undefined, { parts: { slug: `course-${course}` } }).then(
    ({ enrolment: state, batches }) => [state, ...batches.map((batch) => `${batch.enrolment} ${batch.placesLeft}`)],
  );

/** Work as one signed-in person, in one transaction, as the server does it. */
async function as<Result>(id: string, work: (query: (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<Result>) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.person_id', $1, true)", [id]);
    const result = await work(async (text, values = []) => (await client.query<Record<string, unknown>>(text, values)).rows);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
const fill = (id: string, course: string, batches: Record<string, string> = {}, code: string | null = null) =>
  as(id, async (run) => {
    const chosen = Object.entries(batches).map(([courseId, batchId]) => ({ courseId, batchId }));
    await run("select app.save_cart_item($1, 'items', $2, 20)", [course, JSON.stringify(chosen)]);
    if (code) await run("select app.save_cart_coupon($1)", [code]);
  });
const basisOf = (id: string) => as(id, async (run) => (await run("select app.my_cart() ->> 'basis' as basis"))[0]!.basis as string | null);
const order = (id: string, basis: string | null, { key = randomUUID() as string, fingerprint = "same", hold = "30 minutes" } = {}) =>
  as(id, async (run) => (await run("select app.place_order($1, 'en', $2, $3, $4) as id", [basis, key, fingerprint, hold]))[0]!.id as string);
const buy = async (id: string, options?: Parameters<typeof order>[2]) => order(id, await basisOf(id), options);
const conflict = { code: "DS409" };
const endHold = (id: string) =>
  together(server, async (client) => {
    // Its times are fixed, so the test moves them behind the guard's back.
    await client.query("set local session_replication_role = replica");
    await client.query("update app.orders set created_at = now() - interval '2 hours', pay_before = now() - interval '1 hour', held_until = now() - interval '1 hour' where id = $1", [id]);
  });
const stateOf = async (id: string) => (await server.sql<{ state: string }>("select state from app.orders where id = $1", [id]))[0]!.state;

describe("the cart", () => {
  it("gives the example of the agreement: HK$630 with 10% off is HK$567", async () => {
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 3, startsAt: "2027-03-06T02:00:00Z", enrolmentClosesAt: "2027-03-05T15:59:00Z" });
    await coupon(server, "EXAMPLE10");
    await add(course, { batches: [{ courseId: course, batchId: batch }] });
    await tryCode("example10");
    for (const locale of ["en", "zh-HK"] as const) {
      const example = exampleCart(locale);
      const [item] = example.items;
      const [part] = item!.parts;
      const shown = await cart(locale);
      expect(shown).toEqual({
        ...example,
        quote: shown.quote,
        items: [{
          ...item, courseId: course, slug: `course-${course}`,
          parts: [{ ...part, courseId: course, chosenBatchId: batch, batches: [{ ...part!.batches[0], id: batch, startsAt: "2027-03-06T02:00:00.000Z", enrolmentClosesAt: "2027-03-05T15:59:00.000Z" }] }],
        }],
      });
      expect(shown.totalCents).toBe(56_700);
      expect(shown.quote).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("is only for students, and each has their own", async () => {
    const course = await publicCourse(server);
    await add(course);
    expect(await refusal(new Browser().send("GET /cart", undefined, { query }))).toBe("UNAUTHENTICATED");
    const editor = await staffMember(server, "cart-marketing@example.invalid", "marketing");
    expect(await refusal(editor.browser.send("GET /cart", undefined, { query }))).toBe("ACTION_FORBIDDEN");
    await expect(fill(editor.id, course)).rejects.toMatchObject({ code: "DS403" });
    const other = await student(server);
    expect(await as(other, (run) => run("select app.my_cart() -> 'items' as items"))).toEqual([{ items: [] }]);
    for (const table of ["cart_items", "cart_batches", "cart_coupons", "coupons"]) {
      await expect(as(other, (run) => run(`select * from app.${table}`))).rejects.toMatchObject({ code: "42501" });
    }
    await expect(as(other, (run) => run("select app.cart_of($1)", [person]))).rejects.toMatchObject({ code: "42501" });
  });

  it("keeps a course on one list, and leaves out what is not public", async () => {
    const [first, second] = [await publicCourse(server), await publicCourse(server)];
    await add(first);
    await add(second);
    const both = await add(first);
    expect(both.items.map(({ courseId }) => courseId)).toEqual([first, second]);
    const moved = await add(first, { list: "later" });
    expect([moved.items.map(({ courseId }) => courseId), moved.later.map(({ courseId }) => courseId), moved.totalCents]).toEqual([[second], [first], 63_000]);
    await server.sql("update app.courses set withdrawn_number = 1, withdrawn_at = now() where id = any ($1::uuid[])", [[first, second]]);
    expect(await cart()).toMatchObject({ items: [], later: [], hiddenCount: 2, quote: null, totalCents: 0 });
    expect(await refusal(put(first))).toBe("NOT_FOUND");
    for (let time = 0; time < 2; time += 1) {
      expect(await read(cartSchema, browser, "DELETE /cart/items/[id]", undefined, { id: first, query })).toMatchObject({ hiddenCount: 1 });
    }
    expect(await refusal(put(randomUUID()))).toBe("NOT_FOUND");
    expect(await refusal(put("not-an-id"))).toBe("NOT_FOUND");
  });

  it("refuses one course too many, and still changes what is there", async () => {
    const courses = await Promise.all(Array.from({ length: 21 }, () => publicCourse(server)));
    await server.sql("insert into app.cart_items (person_id, course_id, list) select $1, unnest($2::uuid[]), 'items'", [person, courses.slice(1)]);
    expect(await refusal(put(courses[0]!))).toBe("ACTION_FORBIDDEN");
    expect((await add(courses[1]!)).items).toHaveLength(20);
    expect((await add(courses[0]!, { list: "later" })).later).toHaveLength(1);
  });

  it("takes only a public batch of that course, and says when it is full or closed", async () => {
    const [course, other] = [await publicCourse(server), await publicCourse(server)];
    const batch = await publicBatch(server, course, { places: 1 });
    const elsewhere = await publicBatch(server, other);
    expect((await add(course)).items[0]).toMatchObject({ problems: ["batchNeeded"] });
    expect((await cart()).quote).toBeNull();
    for (const wrong of [{ courseId: course, batchId: elsewhere }, { courseId: other, batchId: elsewhere }, { courseId: course, batchId: randomUUID() }]) {
      expect(await refusal(put(course, { batches: [wrong] }))).toBe("NOT_FOUND");
    }
    const batches = [{ courseId: course, batchId: batch }];
    expect((await add(course, { batches })).items[0]).toMatchObject({ problems: [] });

    const buyer = await student(server);
    await fill(buyer, course, { [course]: batch });
    await buy(buyer);
    expect((await cart()).items[0]).toMatchObject({ problems: ["batchFull"], parts: [{ chosenBatchId: batch, batches: [{ placesLeft: 0 }] }] });
    expect((await add(course, { batches })).items[0]!.problems).toEqual(["batchFull"]);
    await server.sql("update app.content_versions set content = content || $2 where item_id = $1", [batch, { enrolmentClosesAt: inDays(-1) }]);
    expect((await cart()).items[0]).toMatchObject({ problems: ["batchClosed"], parts: [{ batches: [] }] });
    expect((await cart()).quote).toBeNull();
  });

  it("shows a bundle with its courses, what they cost apart, and which are owned", async () => {
    const [one, two] = [await publicCourse(server, price(40_000)), await publicCourse(server, price(35_000))];
    const batch = await publicBatch(server, two);
    const bundle = await publicCourse(server, { type: "bundle", bundledCourses: [one, two], modules: [], ...price(60_000) });
    const shown = await add(bundle, { batches: [{ courseId: two, batchId: batch }] });
    expect(shown.items[0]).toMatchObject({
      priceCents: 60_000, separateCents: 75_000, problems: [],
      parts: [{ courseId: one, isOwned: false, batches: [], chosenBatchId: null }, { courseId: two, chosenBatchId: batch }],
    });
    expect((await add(bundle)).items[0]!.problems).toEqual(["batchNeeded"]);

    const owner = await student(server);
    const buyAndPay = async (course: string, batches?: Record<string, string>) => {
      await fill(owner, course, batches);
      const id = await buy(owner);
      await together(server, async (client) => pay(client, await addPayment(client, id), (await client.query<{ total: number }>("select total_cents as total from app.orders where id = $1", [id])).rows[0]!.total));
      await as(owner, (run) => run("select app.remove_cart_item($1)", [course]));
    };
    const problems = () => as(owner, async (run) => (await run("select app.my_cart() -> 'items' -> 0 -> 'problems' as problems"))[0]!.problems);
    await buyAndPay(one);
    await fill(owner, one);
    expect(await problems()).toEqual(["alreadyOwned"]);
    await as(owner, (run) => run("select app.remove_cart_item($1)", [one]));
    await fill(owner, bundle, { [two]: batch });
    expect(await problems()).toEqual([]);
    // It gives everything, also when its batch only starts later.
    await buyAndPay(bundle, { [two]: batch });
    await fill(owner, bundle, { [two]: batch });
    expect(await problems()).toEqual(["alreadyOwned"]);
  });
});

describe("the quote", () => {
  it("changes with everything the student agrees to, and not with places left", async () => {
    const course = await publicCourse(server);
    const [batch, later] = [await publicBatch(server, course, { places: 5 }), await publicBatch(server, course)];
    const code = await newCoupon();
    await tryCode(code);
    const seen = new Set([(await add(course, { batches: [{ courseId: course, batchId: batch }] })).quote]);
    const quote = async () => (await cart()).quote;
    expect(seen).toEqual(new Set([await quote()]));

    const buyer = await student(server);
    await fill(buyer, course, { [course]: batch });
    await buy(buyer);
    expect(seen).toEqual(new Set([await quote()]));
    expect(await basisOf(buyer)).not.toBeNull();

    const changes = [
      () => add(course, { batches: [{ courseId: course, batchId: later }] }),
      () => change(course, price(64_000)),
      () => change(course, { accessDays: 100 }),
      () => change(course, { title: { en: "Another", "zh-HK": "另一個" } }),
      () => server.sql("update app.coupons set percent = 20 where code = $1", [code]),
      () => server.sql("update app.coupons set is_paused = true where code = $1", [code]),
      () => server.sql(`insert into app.content_versions (item_id, number, state, public_from, content)
        select item_id, number + 1, 'published', now(), content from app.content_versions
        where item_id = (select id from app.content_items where slug = 'refunds')`),
    ];
    for (const [index, step] of changes.entries()) {
      await step();
      seen.add(await quote());
      expect([...seen].filter(Boolean)).toHaveLength(index + 2);
    }
  });

  it("belongs to one student", async () => {
    const course = await publicCourse(server);
    const other = await registerFully(server, "cart-other@example.invalid");
    const mine = await add(course);
    const theirs = await read(cartSchema, other, "PUT /cart/items/[id]", { list: "items", batches: [] }, { id: course, query });
    expect(theirs.totalCents).toBe(mine.totalCents);
    expect(theirs.quote).not.toBe(mine.quote);
  });
});

describe("coupons", () => {
  it("says the same for every code that cannot be used", async () => {
    await add(await publicCourse(server));
    const useless = [
      "NEVER-MADE",
      await newCoupon({ startsAt: inDays(1), endsAt: inDays(2) }),
      await newCoupon({ startsAt: inDays(-2), endsAt: inDays(-1) }),
      await newCoupon({ isPaused: true }),
    ];
    for (const code of useless) {
      const shown = await tryCode(code);
      expect(shown).toMatchObject({ coupon: { code, problem: "notValid" }, discountCents: 0, totalCents: 63_000 });
      expect(shown.quote).not.toBeNull();
    }
    expect((await read(cartSchema, browser, "DELETE /cart/coupon", undefined, { query })).coupon).toBeNull();
  });

  it("keeps to its courses, and to bundles only if it may", async () => {
    const [one, two] = [await publicCourse(server), await publicCourse(server)];
    const bundle = await publicCourse(server, { type: "bundle", bundledCourses: [one, two], modules: [] });
    const onlyTwo = await newCoupon({ courses: [two] });
    await add(one);
    expect((await tryCode(onlyTwo)).coupon!.problem).toBe("notForTheseCourses");
    const shown = await add(two);
    expect([shown.coupon!.problem, shown.items.map(({ discountCents }) => discountCents)]).toEqual([null, [0, 6_300]]);
    await add(one, { list: "later" });
    await add(two, { list: "later" });
    await add(bundle);
    expect((await tryCode(await newCoupon({ worksOnBundles: false }))).coupon!.problem).toBe("notForTheseCourses");
    expect((await tryCode(await newCoupon())).discountCents).toBe(6_300);
  });

  it("can be tried only so often", async () => {
    for (let time = 0; time < 20; time += 1) await tryCode(`GUESS-${time}`);
    expect(await refusal(browser.send("PUT /cart/coupon", { code: "GUESS-21" }, { query }))).toBe("RATE_LIMITED");
    expect((await cart()).coupon!.code).toBe("GUESS-19");
  });

  it.each([
    [[63_000], 10, null, [6_300]],
    // Rounded down for each course.
    [[999, 999], 10, null, [99, 99]],
    // Never below HK$1.
    [[105], 90, null, [5]],
    // The cents left over go to the first ones.
    [[10_000, 10_000, 10_000], null, 1_000, [334, 333, 333]],
    [[10_000, 10_000, 10_000], null, 2_000, [667, 667, 666]],
    [[30_000, null, 10_000], null, 1_000, [750, 0, 250]],
    // What one course has no room for goes to the others.
    [[110, 10_000], null, 5_000, [10, 4_990]],
    [[150, 200], null, 500_000, [50, 100]],
    [[200_000_000, 200_000_000], null, 200_000_000, [100_000_000, 100_000_000]],
    [[null, 100], 50, null, [0, 0]],
  ])("shares %j with %s%% or %s cents as %j", async (prices, percent, amount, shares) => {
    expect(await server.sql("select app.coupon_shares($1, $2, $3) as shares", [prices, percent, amount])).toEqual([{ shares }]);
  });
});

describe("enrolment", () => {
  it("is open without limit only for a course that never had a batch", async () => {
    const course = await publicCourse(server);
    expect(await enrolment(course)).toEqual(["open"]);
    const [draft] = await server.sql<{ id: string }>("insert into app.content_items (kind) values ('batches') returning id");
    await server.sql("insert into app.content_versions (item_id, number, content) values ($1, 1, $2)", [draft!.id, { courseId: course }]);
    expect(await enrolment(course)).toEqual(["notOpenYet"]);
    expect((await add(course)).items[0]!.problems).toEqual(["notOpen"]);
    await server.sql("update app.content_items set archived = true where id = $1", [draft!.id]);
    expect(await enrolment(course)).toEqual(["open"]);
    const batch = await publicBatch(server, course, { places: 2 });
    expect(await enrolment(course)).toEqual(["open", "open 2"]);
    await server.sql("update app.content_items set withdrawn_number = 1, withdrawn_at = now() where id = $1", [batch]);
    expect(await enrolment(course)).toEqual(["closed"]);
    await server.sql("update app.content_items set archived = true where id = $1", [batch]);
    expect(await enrolment(course)).toEqual(["closed"]);
  });

  it("follows the places, and a bundle follows its courses", async () => {
    const [free, course] = [await publicCourse(server), await publicCourse(server)];
    const bundle = await publicCourse(server, { type: "bundle", bundledCourses: [free, course], modules: [] });
    const batch = await publicBatch(server, course, { places: 1 });
    expect([await enrolment(course), await enrolment(bundle)]).toEqual([["open", "open 1"], ["open"]]);
    const buyer = await student(server);
    await fill(buyer, course, { [course]: batch });
    const id = await buy(buyer);
    expect([await enrolment(course), await enrolment(bundle), await enrolment(free)]).toEqual([["full", "full 0"], ["full"], ["open"]]);
    // Nothing runs when a hold ends. The next read finds the place free.
    await endHold(id);
    expect([await enrolment(course), await enrolment(bundle)]).toEqual([["open", "open 1"], ["open"]]);
    await server.sql("update app.content_versions set content = content || $2 where item_id = $1", [batch, { enrolmentClosesAt: inDays(-1) }]);
    expect([await enrolment(course), await enrolment(bundle)]).toEqual([["closed", "closed 1"], ["closed"]]);
  });

  it("is refused for a hidden course", async () => {
    for (const slug of ["never-made", "NOT A SLUG"]) {
      expect(await refusal(new Browser().send("GET /courses/[slug]/enrolment", undefined, { parts: { slug } }))).toBe("NOT_FOUND");
    }
  });

  it("does not let a batch become smaller than what is sold", async () => {
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 3 });
    for (let buyers = 0; buyers < 2; buyers += 1) {
      const buyer = await student(server);
      await fill(buyer, course, { [course]: batch });
      await buy(buyer);
    }
    const resize = (places: number, from: string) =>
      server.sql("insert into app.content_versions (item_id, number, state, public_from, content) select item_id, 2, 'published', $3::timestamptz, content || $2 from app.content_versions where item_id = $1 and number = 1", [batch, { places }, from]);
    await expect(resize(1, inDays(0))).rejects.toMatchObject({ code: "DS422", detail: '[{"max": 1000, "min": 2, "code": "OUT_OF_RANGE", "path": "places"}]' });
    // A smaller size that comes later counts now, so nobody is sold a place that will not be there.
    await resize(2, inDays(1));
    expect(await enrolment(course)).toEqual(["full", "full 0"]);
  });
});

describe("an order", () => {
  it("keeps exactly what the student saw, and holds it", async () => {
    const [course, bundled] = [await publicCourse(server), await publicCourse(server)];
    const bundle = await publicCourse(server, { type: "bundle", bundledCourses: [bundled, course], modules: [], ...price(90_001) });
    const batch = await publicBatch(server, course, { places: 2 });
    const buyer = await student(server);
    const code = await newCoupon({ most: 1 });
    await fill(buyer, course, { [course]: batch });
    await fill(buyer, bundle, { [course]: batch }, code);
    const id = await buy(buyer);
    const [saved] = await as(buyer, (run) => run("select state, subtotal_cents, discount_cents, total_cents, coupon_code from app.my_orders where id = $1", [id]));
    expect(saved).toEqual({ state: "awaitingPayment", subtotal_cents: 153_001, discount_cents: 15_300, total_cents: 137_701, coupon_code: code });
    const lines = await as(buyer, (run) => run("select id, course_id, price_cents, discount_cents, access_days, title_zh from app.my_order_lines where order_id = $1 order by position", [id]));
    expect(lines).toMatchObject([
      { course_id: course, price_cents: 63_000, discount_cents: 6_300, access_days: 365, title_zh: "中六代數示例課程" },
      { course_id: bundle, price_cents: 90_001, discount_cents: 9_000 },
    ]);
    const given = await as(buyer, (run) => run("select course_id, batch_id, batch_title_en from app.my_order_courses where line_id = $1 order by position", [lines[1]!.id]));
    expect(given).toEqual([{ course_id: bundled, batch_id: null, batch_title_en: null }, { course_id: course, batch_id: batch, batch_title_en: "Example spring batch" }]);
    // One place, although the course is in it twice. Their own order does not stand in their way.
    expect(await enrolment(course)).toEqual(["open", "open 1"]);
    expect(await basisOf(buyer)).not.toBeNull();
    expect(await as(buyer, (run) => run("select app.my_cart() ->> 'unpaidOrderId' as id"))).toEqual([{ id }]);
  });

  it("is made once for each key, and not at all when anything changed", async () => {
    const course = await publicCourse(server);
    const buyer = await student(server);
    await fill(buyer, course);
    const basis = await basisOf(buyer);
    const key = randomUUID();
    const twice = await Promise.all([order(buyer, basis, { key }), order(buyer, basis, { key })]);
    expect(new Set(twice).size).toBe(1);
    await expect(order(buyer, basis, { key, fingerprint: "another" })).rejects.toMatchObject(conflict);
    await change(course, price(70_000));
    // The key comes first, so a lost reply is answered although the price is another one now.
    expect(await order(buyer, basis, { key })).toBe(twice[0]);
    await expect(order(buyer, basis)).rejects.toMatchObject(conflict);
    await expect(order(buyer, null)).rejects.toMatchObject(conflict);
    expect(await server.sql("select state from app.orders where person_id = $1", [buyer])).toEqual([{ state: "awaitingPayment" }]);
  });

  it("replaces the earlier unpaid one, but not one that is being paid", async () => {
    const buyer = await student(server);
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 1 });
    await fill(buyer, course, { [course]: batch }, await newCoupon({ most: 1 }));
    const first = await buy(buyer);
    const payment = await together(server, (client) => addPayment(client, first));
    const second = await buy(buyer);
    expect([await stateOf(first), await stateOf(second)]).toEqual(["cancelled", "awaitingPayment"]);
    expect(await server.sql("select state from app.payments where id = $1", [payment])).toEqual([{ state: "cancelled" }]);
    await endHold(second);
    const third = await buy(buyer);
    expect(await stateOf(second)).toBe("expired");
    await together(server, async (client) => client.query("update app.payments set state = 'processing' where id = $1", [await addPayment(client, third)]));
    // Now it counts, so their own last place and coupon are taken.
    expect(await basisOf(buyer)).toBeNull();
    const other = await publicCourse(server);
    await as(buyer, (run) => run("select app.remove_cart_item($1)", [course]));
    await fill(buyer, other);
    await expect(buy(buyer)).rejects.toMatchObject(conflict);
    expect(await stateOf(third)).toBe("awaitingPayment");
  });

  it("frees its place when it is paid back in full", async () => {
    const buyer = await student(server);
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 1 });
    await fill(buyer, course, { [course]: batch });
    const id = await buy(buyer);
    await together(server, async (client) => pay(client, await addPayment(client, id)));
    await endHold(id);
    expect(await enrolment(course)).toEqual(["full", "full 0"]);
    await server.sql("select app.end_access(id) from app.order_lines where order_id = $1", [id]);
    expect(await enrolment(course)).toEqual(["open", "open 1"]);
  });
});

describe("many people at once", () => {
  const settled = async (work: Promise<string>[]) => {
    const results = await Promise.allSettled(work);
    const refusals = results.flatMap((result) => (result.status === "rejected" ? [(result.reason as { code: string }).code] : []));
    return { made: results.length - refusals.length, refusals: [...new Set(refusals)] };
  };
  const crowd = (count: number) => Promise.all(Array.from({ length: count }, () => student(server)));

  it("sells the last place once to twenty students", async () => {
    const course = await publicCourse(server);
    const batch = await publicBatch(server, course, { places: 1 });
    const students = await crowd(20);
    await Promise.all(students.map((id) => fill(id, course, { [course]: batch })));
    const seen = await Promise.all(students.map(async (id) => [id, await basisOf(id)] as const));
    expect(seen.every(([, basis]) => basis !== null)).toBe(true);
    expect(await settled(seen.map(([id, basis]) => order(id, basis)))).toEqual({ made: 1, refusals: ["DS409"] });
    expect(await enrolment(course)).toEqual(["full", "full 0"]);
  });

  it("gives the last use of a coupon once to twenty students", async () => {
    const course = await publicCourse(server);
    const code = await newCoupon({ most: 1 });
    const students = await crowd(20);
    await Promise.all(students.map((id) => fill(id, course, {}, code)));
    const seen = await Promise.all(students.map(async (id) => [id, await basisOf(id)] as const));
    expect(await settled(seen.map(([id, basis]) => order(id, basis)))).toEqual({ made: 1, refusals: ["DS409"] });
    // The others see the full price, and can agree to that.
    const loser = (await Promise.all(students.map(async (id) => [id, (await server.sql("select from app.orders where person_id = $1", [id])).length] as const))).find(([, orders]) => orders === 0)![0];
    await buy(loser);
    expect(await server.sql("select total_cents, coupon_code from app.orders where person_id = $1", [loser])).toEqual([{ total_cents: 63_000, coupon_code: null }]);
  });

  it("never waits for ever when two carts hold the same batches the other way round", async () => {
    const [one, two] = [await publicCourse(server), await publicCourse(server)];
    const batches = { [one]: await publicBatch(server, one, { places: 24 }), [two]: await publicBatch(server, two, { places: 24 }) };
    const students = await crowd(20);
    const code = await newCoupon({ most: 20 });
    for (const [index, id] of students.entries()) {
      for (const course of index % 2 ? [one, two] : [two, one]) await fill(id, course, { [course]: batches[course]! }, code);
    }
    const seen = await Promise.all(students.map(async (id) => [id, await basisOf(id)] as const));
    expect(await settled(seen.map(([id, basis]) => order(id, basis)))).toEqual({ made: 20, refusals: [] });
    expect(await enrolment(one)).toEqual(["open", "open 4"]);
  });

  it("lets one student make one order from two tabs", async () => {
    const buyer = await student(server);
    await fill(buyer, await publicCourse(server));
    const basis = await basisOf(buyer);
    await settled([order(buyer, basis), order(buyer, basis)]);
    expect(await server.sql("select state from app.orders where person_id = $1 order by state", [buyer])).toEqual([{ state: "awaitingPayment" }, { state: "cancelled" }]);
  });
});
