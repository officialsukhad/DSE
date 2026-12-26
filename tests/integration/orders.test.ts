import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withClient } from "../../scripts/db/bootstrap";
import { startServer, type TestServer } from "./browser";
import { addOrder, addPayment, paidOrder, pay, publicCourse, receive, student, together } from "./order-records";

/** The rules that the tables themselves keep, whatever a function or a request asks for. */

const day = 24 * 60 * 60 * 1000;
const refused = { code: "23514" };
const forbidden = { code: "42501" };
/** Also when another table still needs the row. */
const kept = { code: expect.stringMatching(/^235(14|03)$/) as string };

let server: TestServer;
/** One connection as the web app, so that every person in this file reuses it. */
let pool: Pool;
let algebra: string;
let cells: string;

beforeAll(async () => {
  server = await startServer();
  pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
  algebra = await publicCourse(server);
  cells = await publicCourse(server);
});
afterAll(async () => {
  await pool?.end();
  await server?.stop();
});

async function as<Row extends object>(person: string | null, text: string, values: unknown[] = []): Promise<Row[]> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    if (person) await client.query("select set_config('app.person_id', $1, true)", [person]);
    const { rows } = await client.query<Row>(text, values);
    await client.query("commit");
    return rows;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

const stateOf = async (order: string) => (await server.sql<{ state: string }>("select state from app.orders where id = $1", [order]))[0]!.state;
const ledgerOf = async (order: string) =>
  (await server.sql<{ kind: string; cents: number }>("select kind, amount_cents as cents from app.ledger_entries where order_id = $1 order by recorded_at", [order]));
const canOpen = async (person: string, course: string) =>
  (await as<{ open: boolean }>(person, "select app.has_course_access($1) as open", [course]))[0]!.open;

const mine = ["my_refunds", "my_receipts", "my_orders", "my_order_lines", "my_order_courses", "my_payments", "my_access"];
const managed = ["managed_orders", "managed_order_lines", "managed_order_courses", "managed_payments", "managed_ledger", "managed_access",
  "managed_refunds", "managed_refund_lines", "managed_refund_history", "managed_reviews"];
const tables = ["orders", "order_lines", "order_courses", "payments", "provider_events", "ledger_entries", "course_access",
  "refunds", "refund_lines", "refund_history", "refund_tries", "disputes"];

describe("who sees an order", () => {
  it("is its student alone, on one reused connection", async () => {
    const [first, second] = [await student(server), await student(server)];
    const one = await paidOrder(server, first, [{ course: algebra }]);
    const two = await paidOrder(server, second, [{ course: algebra }, { course: cells }]);
    for (const [person, order] of [[first, one], [second, two], [first, one]] as const) {
      expect(await as(person, "select id from app.my_orders")).toEqual([{ id: order.id }]);
      expect(await as(person, "select id from app.my_order_lines order by position")).toEqual(order.lineIds.map((id) => ({ id })));
      expect(await as(person, "select distinct line_id as id from app.my_order_courses")).toHaveLength(order.lineIds.length);
      expect(await as(person, "select id from app.my_payments")).toEqual([{ id: order.payment }]);
      expect(await as(person, "select id from app.my_access")).toHaveLength(order.lineIds.length);
    }
    for (const view of [...mine, ...managed]) expect(await as(null, `select * from app.${view}`)).toEqual([]);
    for (const view of managed) expect(await as(first, `select * from app.${view}`)).toEqual([]);
    expect(await canOpen(first, algebra)).toBe(true);
    expect(await canOpen(first, cells)).toBe(false);
    expect((await as<{ open: boolean }>(null, "select app.has_course_access($1) as open", [algebra]))[0]!.open).toBe(false);
  });

  it("and Finance and Super admins, but no other staff", async () => {
    const buyer = await student(server);
    const order = await paidOrder(server, buyer, [{ course: algebra }]);
    await as(buyer, "select app.ask_refund($1, $2, 'timetable', null)", [order.id, order.lineIds]);
    await together(server, async (client) => {
      const again = await addPayment(client, order.id);
      await receive(client, again);
      await client.query("select app.review_payment($1, 'paidTwice')", [again]);
    });
    for (const [workspace, sees] of [["finance", true], ["admin", true], ["support", false], ["marketing", false], ["content", false], ["tutor", false], ["teachingAssistant", false]] as const) {
      const person = await student(server);
      await server.sql("insert into app.workspace_access values ($1, $2)", [person, workspace]);
      expect(await as(person, "select id from app.managed_orders where id = $1", [order.id])).toHaveLength(sees ? 1 : 0);
      for (const view of managed) expect((await as(person, `select * from app.${view}`)).length > 0).toBe(sees);
      // Their own pages show only their own orders, whatever else they hold.
      for (const view of mine) expect(await as(person, `select * from app.${view}`)).toEqual([]);
    }
  });

  it("shows Finance no payment page, and a student no reason for a review", async () => {
    const columns = async (view: string) =>
      (await server.sql<{ name: string }>("select column_name as name from information_schema.columns where table_schema = 'app' and table_name = $1", [view])).map(({ name }) => name);
    expect(await columns("managed_payments")).not.toContain("page_url");
    expect(await columns("my_payments")).not.toContain("review_reason");
    for (const view of ["my_orders", "managed_orders"]) expect(await columns(view)).not.toContain("request_key");
  });
});

describe("the logins of the server", () => {
  it.each(tables)("cannot read or change app.%s", async (table) => {
    const person = await student(server);
    for (const text of [`select * from app.${table}`, `insert into app.${table} default values`, `delete from app.${table}`, `truncate app.${table}`]) {
      await expect(as(person, text)).rejects.toMatchObject(forbidden);
      await expect(withClient(server.database.signIn, (client) => client.query(text))).rejects.toMatchObject(forbidden);
    }
    // Asked instead of tried, because Postgres complains about some columns before it looks at the login.
    const [may] = await as<{ update: boolean }>(person, "select has_any_column_privilege($1, 'update') as update", [`app.${table}`]);
    expect(may).toEqual({ update: false });
  });

  it.each([
    "select app.receive_payment(gen_random_uuid(), 'HKD', 100, 'x', 'visa')",
    "select app.buy_order(gen_random_uuid())",
    "select app.review_payment(gen_random_uuid(), 'placeGone')",
    "select app.end_access(gen_random_uuid())",
    "select app.check_order(gen_random_uuid())",
    "select app.send_refund(gen_random_uuid())",
    "select app.finish_refund(gen_random_uuid(), 'x')",
    "select app.apply_refund_report('simulated', gen_random_uuid(), 1, 'x', 'succeeded', 'HKD', 1, null, null, null)",
    "select app.set_refund_amounts(gen_random_uuid(), '[]')",
    "select app.add_refund_step(gen_random_uuid(), 'confirm', null)",
    "update app.my_orders set paid_at = now()",
    "update app.my_access set ends_at = now()",
    "insert into app.managed_ledger default values",
  ])("cannot confirm a payment or give access: %s", async (text) => {
    await expect(as(await student(server), text)).rejects.toMatchObject(forbidden);
    await expect(withClient(server.database.signIn, (client) => client.query(text))).rejects.toMatchObject(forbidden);
  });
});

describe("the money record", () => {
  it("cannot be changed or removed, not even by the owner of the tables", async () => {
    const order = await paidOrder(server, await student(server), [{ course: algebra }]);
    const asOwner = (text: string) => withClient(server.database.migration, (client) => client.query(text));
    // Row rules would hide the rows from the owner too, if it did not own them. So check that there is one to change.
    expect((await asOwner(`select from app.ledger_entries where order_id = '${order.id}'`)).rowCount).toBe(1);
    for (const table of ["ledger_entries", "provider_events", "order_lines", "order_courses"]) {
      await expect(asOwner(`truncate app.${table} cascade`)).rejects.toMatchObject(refused);
    }
    for (const text of [
      "update app.ledger_entries set amount_cents = 1",
      "delete from app.ledger_entries",
      "update app.order_lines set price_cents = 100",
      "delete from app.order_lines",
      "update app.order_courses set starts_at = now()",
      "update app.orders set email = 'other@example.invalid'",
      "update app.orders set subtotal_cents = 100",
      "delete from app.orders",
      "update app.payments set amount_cents = 100",
      "delete from app.payments",
      "update app.course_access set ends_at = ends_at + interval '1 day'",
      "delete from app.course_access",
    ]) {
      await expect(asOwner(text), text).rejects.toMatchObject(kept);
    }
    expect(await ledgerOf(order.id)).toEqual([{ kind: "payment", cents: 63_000 }]);
  });

  it("never pays back more than arrived, also when two refunds come at once", async () => {
    const order = await paidOrder(server, await student(server), [{ course: algebra }]);
    const payBack = (cents: number) =>
      server.sql("insert into app.ledger_entries (order_id, payment_id, kind, currency, amount_cents) values ($1, $2, 'refund', 'HKD', $3)", [order.id, order.payment, -cents]);
    await expect(payBack(63_001)).rejects.toMatchObject(refused);
    await payBack(3_000);
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => payBack(25_000)));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(2);
    await payBack(10_000);
    await expect(payBack(1)).rejects.toMatchObject(refused);
  });

  it("has one entry for the money that arrived, of the right amount and currency", async () => {
    const order = await paidOrder(server, await student(server), [{ course: algebra }]);
    const add = (kind: string, currency: string, cents: number, payment = order.payment) =>
      server.sql("insert into app.ledger_entries (order_id, payment_id, kind, currency, amount_cents) values ($1, $2, $3, $4, $5)", [order.id, payment, kind, currency, cents]);
    await expect(add("payment", "HKD", 63_000)).rejects.toMatchObject({ code: "23505" });
    await expect(add("refund", "USD", -100)).rejects.toMatchObject(refused);
    await expect(add("refund", "HKD", 100)).rejects.toMatchObject(refused);
    // Another order's payment.
    const other = await paidOrder(server, await student(server), [{ course: algebra }]);
    await expect(add("refund", "HKD", -100, other.payment)).rejects.toMatchObject({ code: "23503" });
  });
});

describe("an order and its payment", () => {
  it("are saved together with the ledger and the access, or not at all", async () => {
    const person = await student(server);
    const { id, payment } = await together(server, async (client) => {
      const order = await addOrder(client, person, [{ course: algebra }]);
      return { ...order, payment: await addPayment(client, order.id) };
    });
    const halves: [string, string][] = [
      ["paid without money", `update app.orders set state = 'paid', paid_at = now() where id = '${id}'`],
      ["money without a decision", `select app.receive_payment('${payment}', 'HKD', 63000, 'made-up', null)`],
      ["money outside the ledger", `update app.payments set state = 'paid', paid_at = now(), received_currency = 'HKD', received_cents = 63000, buys_order = true where id = '${payment}'`],
      ["a review with no payment", `update app.orders set state = 'underReview' where id = '${id}'`],
      [
        "access without a payment",
        `insert into app.course_access (person_id, course_id, line_id, starts_at, ends_at)
          select '${person}', course_id, id, now(), now() + interval '1 day' from app.order_lines where order_id = '${id}'`,
      ],
    ];
    for (const [name, text] of halves) {
      await expect(together(server, (client) => client.query(text)), name).rejects.toMatchObject(refused);
    }
    expect(await stateOf(id)).toBe("awaitingPayment");
    expect(await ledgerOf(id)).toEqual([]);
    expect(await canOpen(person, algebra)).toBe(false);

    await together(server, (client) => pay(client, payment, 63_000));
    expect(await stateOf(id)).toBe("paid");
    expect(await canOpen(person, algebra)).toBe(true);
    // The same money again.
    await expect(together(server, (client) => pay(client, payment, 63_000))).rejects.toMatchObject({ code: "DS409" });
  });

  it("must add up: HK$630 with 10% off is HK$567, and no line is free", async () => {
    const person = await student(server);
    const order = await paidOrder(server, person, [{ course: algebra, price: 63_000, discount: 6_300 }]);
    expect(await as(person, "select total_cents from app.my_orders")).toEqual([{ total_cents: 56_700 }]);
    expect(await ledgerOf(order.id)).toEqual([{ kind: "payment", cents: 56_700 }]);
    const other = await student(server);
    const add = (...given: Parameters<typeof addOrder> extends [unknown, ...infer Rest] ? Rest : never) =>
      together(server, (client) => addOrder(client, ...given));
    await expect(add(other, [{ course: algebra }], { total: 62_999 })).rejects.toMatchObject(refused);
    await expect(add(other, [{ course: algebra, price: 1_000, discount: 901 }])).rejects.toMatchObject(refused);
    await expect(add(other, [], { total: 100 })).rejects.toMatchObject(refused);
    await expect(add(other, [{ course: algebra, gives: [] }])).rejects.toMatchObject(refused);
    await expect(
      server.sql(
        `insert into app.order_lines (order_id, position, course_id, course_number, title_en, title_zh, type, artwork, access_days, price_cents)
          values ($1, 2, $2, 1, 'Later', '後加', 'fullSyllabus', 'mathematics', 1, 100)`,
        [order.id, cells],
      ),
    ).rejects.toMatchObject(refused);
  });

  it("must match: another amount or currency never buys it", async () => {
    for (const [currency, cents] of [["HKD", 62_999], ["HKD", 63_001], ["USD", 63_000]] as const) {
      const person = await student(server);
      const { id, payment } = await together(server, async (client) => {
        const order = await addOrder(client, person, [{ course: algebra }]);
        return { ...order, payment: await addPayment(client, order.id) };
      });
      await expect(together(server, async (client) => {
        await receive(client, payment, cents, currency);
        await client.query("select app.buy_order($1)", [payment]);
      })).rejects.toMatchObject(refused);
      await together(server, async (client) => {
        await receive(client, payment, cents, currency);
        await client.query("select app.review_payment($1, 'wrongAmount')", [payment]);
      });
      expect(await stateOf(id)).toBe("underReview");
      expect(await ledgerOf(id)).toEqual([{ kind: "payment", cents }]);
      expect(await canOpen(person, algebra)).toBe(false);
      // Nobody can accept it later either.
      await expect(together(server, (client) => client.query("select app.buy_order($1)", [payment]))).rejects.toMatchObject(refused);
    }
  });

  it("stay paid when a second payment arrives, which gives nothing", async () => {
    const person = await student(server);
    const order = await paidOrder(server, person, [{ course: algebra }]);
    const second = await together(server, async (client) => {
      const payment = await addPayment(client, order.id);
      await receive(client, payment);
      await client.query("select app.review_payment($1, 'paidTwice')", [payment]);
      return payment;
    });
    expect(await stateOf(order.id)).toBe("paid");
    expect(await as(person, "select id from app.my_access")).toHaveLength(1);
    expect(await ledgerOf(order.id)).toHaveLength(2);
    await expect(together(server, (client) => client.query("select app.buy_order($1)", [second]))).rejects.toMatchObject(refused);
  });

  it("allow a late payment, and then a decision", async () => {
    const person = await student(server);
    const cancelled = () =>
      together(server, async (client) => {
        const order = await addOrder(client, person, [{ course: cells }]);
        const payment = await addPayment(client, order.id);
        await client.query("update app.payments set state = 'expired' where id = $1", [payment]);
        await client.query("update app.orders set state = 'cancelled' where id = $1", [order.id]);
        return { ...order, payment };
      });
    const bought = await cancelled();
    await together(server, (client) => pay(client, bought.payment, 63_000));
    expect(await stateOf(bought.id)).toBe("paid");

    const waiting = await cancelled();
    await together(server, async (client) => {
      await receive(client, waiting.payment);
      await client.query("select app.review_payment($1, 'alreadyOwned')", [waiting.payment]);
    });
    expect(await stateOf(waiting.id)).toBe("underReview");
    await together(server, (client) => client.query("select app.buy_order($1)", [waiting.payment]));
    expect(await stateOf(waiting.id)).toBe("paid");
    expect(await ledgerOf(waiting.id)).toHaveLength(1);
  });

  it("allow one unpaid order for each student, and one open try for each order", async () => {
    const person = await student(server);
    const { id } = await together(server, async (client) => {
      const order = await addOrder(client, person, [{ course: algebra }]);
      await addPayment(client, order.id);
      return order;
    });
    await expect(together(server, (client) => addOrder(client, person, [{ course: cells }]))).rejects.toMatchObject({ code: "23505" });
    await expect(together(server, (client) => addPayment(client, id))).rejects.toMatchObject({ code: "23505" });
  });

  it("end by themselves when the time has passed", async () => {
    const person = await student(server);
    const { id } = await together(server, (client) => addOrder(client, person, [{ course: algebra }]));
    expect(await as(person, "select state from app.my_orders")).toEqual([{ state: "awaitingPayment" }]);
    await expect(server.sql("update app.orders set state = 'expired' where id = $1", [id])).rejects.toMatchObject(refused);
    // The database's clock decides, so the test moves the times instead. Triggers would refuse that.
    await together(server, async (client) => {
      await client.query("set local session_replication_role = replica");
      await client.query("update app.orders set created_at = now() - interval '1 hour', pay_before = now() - interval '1 second', held_until = now() - interval '1 second' where id = $1", [id]);
    });
    expect(await as(person, "select state from app.my_orders")).toEqual([{ state: "expired" }]);
    await server.sql("update app.orders set state = 'expired' where id = $1", [id]);
    await expect(server.sql("update app.orders set state = 'awaitingPayment' where id = $1", [id])).rejects.toMatchObject(refused);
  });
});

describe("the state of one payment", () => {
  const states = ["pending", "processing", "failed", "cancelled", "expired"] as const;
  const allowed: Record<(typeof states)[number], readonly string[]> = {
    pending: ["pending", "processing", "failed", "cancelled", "expired"],
    processing: ["processing", "failed", "cancelled", "expired"],
    failed: ["failed"],
    cancelled: ["cancelled"],
    expired: ["expired"],
  };

  it.each(states)("never goes backwards from %s, and can always become paid", async (from) => {
    for (const to of states) {
      const change = together(server, async (client) => {
        const order = await addOrder(client, await student(server), [{ course: algebra }]);
        const payment = await addPayment(client, order.id);
        await client.query("update app.payments set state = $2 where id = $1", [payment, from]);
        await client.query("update app.payments set state = $2 where id = $1", [payment, to]);
      });
      if (allowed[from].includes(to)) await change;
      else await expect(change).rejects.toMatchObject(refused);
    }
    await together(server, async (client) => {
      const order = await addOrder(client, await student(server), [{ course: algebra }]);
      const payment = await addPayment(client, order.id);
      await client.query("update app.payments set state = $2 where id = $1", [payment, from]);
      await pay(client, payment, 63_000);
    });
  });

  it("is final once paid", async () => {
    const { payment } = await paidOrder(server, await student(server), [{ course: algebra }]);
    for (const change of [...states.map((state) => `state = '${state}', paid_at = null, received_currency = null, received_cents = null, buys_order = false`), "received_cents = 1, buys_order = false", "buys_order = false", "reference = 'other'", "review_reason = 'paidTwice'"]) {
      await expect(server.sql(`update app.payments set ${change} where id = $1`, [payment]), change).rejects.toMatchObject(refused);
    }
  });

  it("asks for the order's total, and starts as pending", async () => {
    const { id } = await together(server, async (client) => addOrder(client, await student(server), [{ course: algebra }]));
    const add = (state: string, cents: number) =>
      server.sql("insert into app.payments (order_id, provider, state, amount_cents, closes_at) values ($1, 'simulated', $2, $3, now())", [id, state, cents]);
    await expect(add("pending", 100)).rejects.toMatchObject(refused);
    await expect(add("processing", 63_000)).rejects.toMatchObject(refused);
  });
});

describe("a message from the payment company", () => {
  it("is stored once, and never changes", async () => {
    const { payment } = await paidOrder(server, await student(server), [{ course: algebra }]);
    const add = (key: string, result: string, id: string | null) =>
      server.sql(
        `insert into app.provider_events (provider, event_key, body_hash, payment_id, state, currency, amount_cents, happened_at, result)
          values ('simulated', $1, $2, $3, 'paid', 'HKD', 63000, now(), $4)`,
        [key, "a".repeat(64), id, result],
      );
    await add("made-up-1", "applied", payment);
    await expect(add("made-up-1", "applied", payment)).rejects.toMatchObject({ code: "23505" });
    await expect(add("made-up-2", "applied", null)).rejects.toMatchObject(refused);
    await add("made-up-3", "unknown", null);
    await expect(server.sql("update app.provider_events set result = 'late'")).rejects.toMatchObject(refused);
    await expect(server.sql("delete from app.provider_events")).rejects.toMatchObject(refused);
  });
});

describe("access", () => {
  it("has one record for each reason, so ending one never ends another", async () => {
    const person = await student(server);
    const bundle = await publicCourse(server);
    const alone = await paidOrder(server, person, [{ course: algebra }]);
    const together_ = await paidOrder(server, person, [{ course: bundle, gives: [algebra, cells] }]);
    expect(await as(person, "select id from app.my_access")).toHaveLength(3);
    await server.sql("select app.end_access($1)", [together_.lineIds[0]]);
    expect(await canOpen(person, algebra)).toBe(true);
    expect(await canOpen(person, cells)).toBe(false);
    await server.sql("select app.end_access($1)", [alone.lineIds[0]]);
    expect(await canOpen(person, algebra)).toBe(false);
    // Ending it again keeps the first time, and nothing brings it back.
    await server.sql("select app.end_access($1)", [alone.lineIds[0]]);
    await expect(server.sql("update app.course_access set withdrawn_at = null where line_id = $1", [alone.lineIds[0]])).rejects.toMatchObject(refused);
    expect(await stateOf(alone.id)).toBe("paid");
  });

  it("starts at payment, or at the start of a later batch, and lasts the days that were bought", async () => {
    const person = await student(server);
    const startsAt = new Date(Date.now() + 40 * day);
    const past = new Date(Date.now() - 2 * day);
    await paidOrder(server, person, [{ course: algebra, startsAt }, { course: cells, startsAt: past }]);
    const rows = await as<{ course_id: string; state: string; starts_at: Date; ends_at: Date }>(person, "select course_id, state, starts_at, ends_at from app.my_access");
    const later = rows.find(({ course_id }) => course_id === algebra)!;
    const now = rows.find(({ course_id }) => course_id === cells)!;
    expect(later).toMatchObject({ state: "upcoming", starts_at: startsAt });
    expect(now.state).toBe("active");
    expect(Math.abs(now.starts_at.getTime() - Date.now())).toBeLessThan(60_000);
    for (const { starts_at, ends_at } of rows) expect(ends_at.getTime() - starts_at.getTime()).toBe(365 * day);
    expect(await canOpen(person, algebra)).toBe(false);
    expect(await canOpen(person, cells)).toBe(true);
  });

  it("belongs to the student who bought it", async () => {
    const other = await student(server);
    await expect(
      together(server, async (client) => {
        const order = await addOrder(client, await student(server), [{ course: algebra }]);
        const payment = await addPayment(client, order.id);
        await receive(client, payment);
        await client.query("update app.payments set buys_order = true where id = $1", [payment]);
        await client.query("update app.orders set state = 'paid', paid_at = now() where id = $1", [order.id]);
        await client.query(
          `insert into app.course_access (person_id, course_id, line_id, starts_at, ends_at)
            values ($1, $2, $3, now(), now() + interval '1 day')`,
          [other, algebra, order.lineIds[0]],
        );
      }),
    ).rejects.toMatchObject(refused);
  });
});

describe("an order's number", () => {
  it("is easy to read out, and never the same twice", async () => {
    const rows = await server.sql<{ number: string }>("select app.new_number('DSE') as number from generate_series(1, 2000)");
    expect(new Set(rows.map(({ number }) => number)).size).toBe(2000);
    for (const { number } of rows) expect(number).toMatch(/^DSE-[2-9A-HJ-NP-Z]{8}$/);
  });
});
