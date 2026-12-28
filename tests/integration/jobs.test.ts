import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsResponseSchema, orderSchema, receiptSchema } from "../../src/contracts/commerce";
import { failedEmailsResponseSchema } from "../../src/contracts/commerce-staff";
import type { Message } from "../../src/server/messages/messages";
import { exampleReceipt } from "../support/commerce-examples";
import { readSimulatedMessages } from "../support/simulated-messages";
import { signedByQueue } from "../support/simulated-queue";
import { Browser, logLines, origin, registerFully, startServer, type TestServer } from "./browser";
import { addOrder, addPayment, paidOrder, publicCourse, receive, together } from "./order-records";
import { read, refusal } from "./publishing-people";
import { idOf, staffMember } from "./staff-people";

/** Stands in for the email provider's bad days. It fails before or after the email has gone. */
const provider = vi.hoisted(() => ({ fails: null as "before" | "after" | null, tried: 0 }));
vi.mock("../../src/server/messages/messages", async (original) => {
  const real = await original<typeof import("../../src/server/messages/messages")>();
  return {
    ...real,
    sendMessage: async (message: Message) => {
      if (!message.key) return real.sendMessage(message);
      provider.tried += 1;
      if (provider.fails === "before") throw new Error("made-up fault about buyer@example.invalid");
      await real.sendMessage(message);
      if (provider.fails === "after") throw new Error("The reply was lost");
    },
  };
});

const email = "job-buyer@example.invalid";
const signingKey = "made-up-signing-key-1";
let server: TestServer;
let student: Browser;
let person: string;
let other: Browser;
let course: string;

beforeAll(async () => {
  server = await startServer();
  [student, other] = [await registerFully(server, email), await registerFully(server, "job-other@example.invalid")];
  person = await idOf(server, email);
  course = await publicCourse(server);
});
afterAll(() => server?.stop());
beforeEach(async () => {
  Object.assign(provider, { fails: null, tried: 0 });
  vi.unstubAllGlobals();
  await server.sql("delete from app.outbox");
  await server.sql("delete from app.notifications");
  await server.sql("delete from identity.sent_emails");
  await server.sql("update app.job_clock set wake_at = null");
});

/** One statement of this person, as the web app's login. */
async function as(who: string, text: string, values: unknown[] = []): Promise<unknown[]> {
  const pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
  try {
    await pool.query("select set_config('app.person_id', $1, false)", [who]);
    return (await pool.query<object>(text, values)).rows;
  } finally {
    await pool.end();
  }
}

const run = async () => (await import("../../src/server/jobs/run")).runJobs();
const about = (order: string) =>
  readSimulatedMessages(server.messages, email).filter((message) => "orderId" in message && message.orderId === order);
const jobs = () => server.sql<{ attempts: number; done: boolean; aside: boolean; problem: string | null }>(
  "select attempts, done_at is not null as done, set_aside_at is not null as aside, problem from app.outbox order by created_at",
);
/** The time of the next try has come. */
const soon = () => server.sql("update app.outbox set due_at = clock_timestamp()");
const buy = () => paidOrder(server, person, [{ course, discount: 6_300 }]);
const notices = async (browser: Browser, query = "?locale=en") => read(notificationsResponseSchema, browser, "GET /notifications", undefined, { query });

async function reviewed(reason = "placeGone"): Promise<{ id: string; payment: string }> {
  return together(server, async (client) => {
    const { id } = await addOrder(client, person, [{ course }]);
    const payment = await addPayment(client, id);
    await receive(client, payment);
    await client.query("select app.review_payment($1, $2)", [payment, reason]);
    return { id, payment };
  });
}

describe("a receipt", () => {
  it("is there as soon as the order is paid, in both languages, and never changes", async () => {
    const { id } = await buy();
    const order = await read(orderSchema, student, "GET /orders/[id]", undefined, { id, query: "?locale=en" });
    expect(order.receipts).toEqual([{ id: expect.any(String) as string, number: expect.stringMatching(/^R-[2-9A-Z]{8}$/) as string, kind: "receipt", issuedAt: order.paidAt }]);
    const receipt = await read(receiptSchema, student, "GET /receipts/[id]", undefined, { id: order.receipts[0]!.id });
    expect(receipt).toEqual({
      ...exampleReceipt, ...order.receipts[0], orderNumber: order.number, paidAt: expect.any(String) as string, method: "visa",
      reference: expect.stringMatching(/^made-up-/) as string, student: { name: "Made Up", email: "made-up@example.invalid" },
      lines: [{ title: { en: "Made up", "zh-HK": "虛構" }, priceCents: 63_000, discountCents: 6_300 }],
    });
    await expect(server.sql("update app.receipts set number = 'R-CHANGED' where order_id = $1", [id])).rejects.toMatchObject({ code: "23514" });
    await expect(server.sql("delete from app.receipts where order_id = $1", [id])).rejects.toMatchObject({ code: "23514" });
  });

  it("is for its student, and for those who may see payments", async () => {
    const { id } = await buy();
    const [{ receipt }] = await server.sql<{ receipt: string }>("select id as receipt from app.receipts where order_id = $1", [id]) as [{ receipt: string }];
    const open = (browser: Browser, address = receipt) => browser.send("GET /receipts/[id]", undefined, { id: address });
    for (const workspace of ["finance", "admin"] as const) {
      const { browser } = await staffMember(server, `receipt-${workspace}@example.invalid`, workspace);
      expect((await read(receiptSchema, browser, "GET /receipts/[id]", undefined, { id: receipt })).id).toBe(receipt);
    }
    for (const workspace of ["support", "marketing", "tutor"] as const) {
      expect(await refusal(open((await staffMember(server, `receipt-${workspace}@example.invalid`, workspace)).browser))).toBe("NOT_FOUND");
    }
    expect(await refusal(open(other))).toBe("NOT_FOUND");
    for (const address of [randomUUID(), "not-an-id"]) expect(await refusal(open(student, address))).toBe("NOT_FOUND");
    expect(await refusal(open(new Browser()))).toBe("UNAUTHENTICATED");
  });

  it("cannot be missing from a paid order, or exist for another", async () => {
    await expect(together(server, async (client) => {
      const { id } = await addOrder(client, person, [{ course }]);
      const payment = await addPayment(client, id);
      await receive(client, payment);
      await client.query("select set_config('app.receipt_issuer', '', true)");
      await client.query("select app.buy_order($1)", [payment]);
    })).rejects.toMatchObject({ code: "DS503" });
    const { id, payment } = await reviewed();
    await expect(server.sql("insert into app.receipts (number, order_id, payment_id, issued_at, issuer) values ('R-MADEUP1', $1, $2, now(), $3)", [id, payment, exampleReceipt.issuer])).rejects.toMatchObject({ code: "23514" });
  });
});

describe("the job", () => {
  it("sends one email for an order, however often and however many at a time it runs", async () => {
    const { id } = await buy();
    const { id: waiting } = await reviewed();
    await Promise.all([run(), run(), run(), run()]);
    await run();
    expect(about(id)).toEqual([{ kind: "orderPaid", to: email, language: "en", orderId: id, orderNumber: expect.stringMatching(/^DSE-/) as string, key: expect.any(String) as string, sellerNames: ["Example Education (made up)"] }]);
    expect(about(waiting)).toMatchObject([{ kind: "orderUnderReview" }]);
    expect(provider.tried).toBe(2);
    expect(await jobs()).toEqual(Array(2).fill({ attempts: 1, done: true, aside: false, problem: null }));
  });

  it("stopped at any point and run again, still gives one receipt, one notification and one email", async () => {
    // Before the email, after it, and between the email and writing that down.
    for (const stop of ["before", "after", "unsaved"] as const) {
      const { id } = await buy();
      if (stop === "unsaved") {
        await server.sql("create function public.stop() returns trigger language plpgsql as $$ begin raise exception 'made-up fault'; end $$");
        await server.sql("create trigger stop before update of done_at on app.outbox for each row when (new.done_at is not null) execute function public.stop()");
        await expect(run()).rejects.toThrow();
        await server.sql("drop function public.stop() cascade");
        // Another try waits until the first is surely over.
        await run();
        expect(await jobs()).toMatchObject([{ attempts: 1, done: false }]);
      } else {
        provider.fails = stop;
        await run();
        provider.fails = null;
      }
      expect(about(id)).toHaveLength(stop === "before" ? 0 : 1);
      await soon();
      await run();
      expect(about(id)).toHaveLength(1);
      expect(await jobs()).toEqual([{ attempts: 2, done: true, aside: false, problem: null }]);
      expect(await server.sql("select id from app.receipts where order_id = $1", [id])).toHaveLength(1);
      expect(await server.sql("select id from app.notifications where order_id = $1", [id])).toHaveLength(1);
      await server.sql("delete from app.outbox");
    }
  });

  it("waits longer after each failure, then sets it aside, where only a Super admin sees it and tries it again", async () => {
    const { id } = await buy();
    provider.fails = "before";
    const waits: number[] = [];
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await run();
      const [row] = await server.sql<{ minutes: number }>("select round(extract(epoch from due_at - clock_timestamp()) / 60)::int as minutes from app.outbox");
      waits.push(row!.minutes);
      await soon();
    }
    expect(waits).toEqual([1, 5, 30, 120, 0]);
    await run();
    expect(provider.tried).toBe(5);
    expect(await jobs()).toEqual([{ attempts: 5, done: false, aside: true, problem: "sendFailed" }]);
    expect(logLines.filter((line) => line.includes("job.setAside"))).toHaveLength(1);
    expect(logLines.join("\n")).not.toContain("buyer@example.invalid");

    const admin = await staffMember(server, "failed-admin@example.invalid", "admin");
    const finance = await staffMember(server, "failed-finance@example.invalid", "finance", "support");
    const list = async () => (await read(failedEmailsResponseSchema, admin.browser, "GET /failed-emails")).items;
    const retry = (browser: Browser, job: string, key?: string) =>
      browser.send("POST /failed-emails/[id]/retry", { note: "The provider works again" }, { id: job, key });
    const [failed] = await list();
    expect(failed).toMatchObject({ kind: "orderPaid", attempts: 5, problem: "sendFailed", order: { id } });
    expect(JSON.stringify(failed)).not.toContain("buyer");
    const job = failed!.id;
    for (const browser of [finance.browser, student]) {
      expect(await refusal(browser.send("GET /failed-emails"))).toBe("FORBIDDEN");
      expect(await refusal(retry(browser, job))).toBe("FORBIDDEN");
    }
    // The database refuses them too, whatever the server asks for.
    expect(await as(finance.id, "select id from app.managed_jobs")).toEqual([]);
    await expect(as(finance.id, "select app.retry_job($1, 'Made up', true, null)", [job])).rejects.toMatchObject({ code: "DS403" });
    expect(await refusal(retry(admin.browser, randomUUID()))).toBe("NOT_FOUND");
    await server.sql("update identity.sessions set password_confirmed_at = now() - interval '11 minutes' where user_id = $1", [admin.id]);
    expect(await refusal(retry(admin.browser, job))).toBe("PASSWORD_REQUIRED");
    await server.sql("update identity.sessions set password_confirmed_at = now() where user_id = $1", [admin.id]);
    expect(await list()).toHaveLength(1);

    provider.fails = null;
    const key = randomUUID();
    for (const same of [key, key, randomUUID()]) expect((await retry(admin.browser, job, same)).status).toBe(204);
    // Asking starts the job too, after the reply.
    await vi.waitFor(async () => expect(await jobs()).toMatchObject([{ done: true, aside: false, problem: null }]), 5000);
    expect((await retry(admin.browser, job)).status).toBe(204);
    expect(await list()).toEqual([]);
    expect(await server.sql("select actor_id, action, reason from app.audit_events where record_id = $1", [job])).toEqual([
      { actor_id: admin.id, action: "commerce.jobRetried", reason: "The provider works again" },
    ]);
    await run();
    expect(about(id)).toHaveLength(1);
  });

  it("sets aside a job that stops the server each time", async () => {
    await buy();
    await server.sql("update app.outbox set attempts = 5");
    await run();
    expect(provider.tried).toBe(0);
    expect(await jobs()).toEqual([{ attempts: 5, done: false, aside: true, problem: "cutShort" }]);
  });

  it("leaves half of the day's emails for codes, and sends the rest later without counting a failure", async () => {
    const { countEmail } = await import("../../src/server/limits/emails");
    await server.sql("insert into identity.sent_emails (sent_at) select now() - interval '23 hours' from generate_series(1, 140)");
    const { id } = await buy();
    await run();
    expect(about(id)).toEqual([]);
    expect(await jobs()).toEqual([{ attempts: 0, done: false, aside: false, problem: null }]);
    const [{ minutes }] = await server.sql<{ minutes: number }>("select round(extract(epoch from due_at - clock_timestamp()) / 60)::int as minutes from app.outbox") as [{ minutes: number }];
    expect(minutes).toBe(60);
    // Someone can still register and sign in.
    await expect(countEmail("registration", () => Promise.resolve("sent"))).resolves.toBe("sent");
    await expect(countEmail("other", () => Promise.resolve("sent"))).resolves.toBe("sent");
    await server.sql("delete from identity.sent_emails");
    await soon();
    await run();
    expect(about(id)).toHaveLength(1);
  });

  it("tells a student once that an order ended unpaid", async () => {
    const id = await together(server, async (client) => {
      const order = await addOrder(client, person, [{ course }]);
      await client.query("set local session_replication_role = replica");
      await client.query("update app.orders set created_at = created_at - interval '1 hour', pay_before = pay_before - interval '1 hour', held_until = held_until - interval '1 hour' where id = $1", [order.id]);
      return order.id;
    });
    await Promise.all([run(), run()]);
    await run();
    expect((await notices(student)).items).toMatchObject([{ notice: { kind: "orderExpired", orderId: id } }]);
    expect(await server.sql("select state from app.orders where id = $1", [id])).toEqual([{ state: "expired" }]);
    expect(about(id)).toEqual([]);
  });

  it("can read nothing, and do nothing but its own work", async () => {
    const granted = await server.sql<{ name: string }>(
      "select proname as name from pg_proc join pg_namespace on pg_namespace.oid = pronamespace where nspname in ('app', 'identity') and has_function_privilege('dse_jobs', pg_proc.oid, 'execute') order by 1",
    );
    expect(granted.map(({ name }) => name)).toEqual(["apply_video_report", "captions_sent", "captions_to_send", "check_former_batch", "clean_former_batches", "copy_is_ready", "copy_was_removed", "end_former_reading", "ended_copies", "expire_orders", "fail_job", "finish_job", "fix_game_sets", "forget_conversations", "forget_deleted_posts", "forget_file", "forget_showings", "forget_wake", "keep_check", "keep_former_connection", "keep_former_orders", "keep_former_page", "mark_again", "measure_site", "plan_wake", "postpone_former_reading", "postpone_job", "remind_alerts", "remind_former_buyers", "remind_plans", "reward_referrals", "run_former_batch", "sells_to_everyone", "send_announcements", "take_checks", "take_comparison", "take_copy", "take_former_reading", "take_job", "take_renewals", "take_unused_files", "tell_about_invitations", "tell_readers", "tell_waitlist"]);
    expect(await server.sql("select table_name from information_schema.role_table_grants where grantee = 'dse_jobs'")).toEqual([]);
    for (const call of ["select app.take_job('1 minute', 5)", "select * from app.outbox", "select * from app.receipt_details", "select app.expire_orders(5)"]) {
      await expect(as(person, call)).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("the queue", () => {
  const withQueue = (refusals = 0) => {
    const wakes: string[] = [];
    vi.stubGlobal("fetch", (address: string, { headers }: { headers: Record<string, string> }) => {
      expect(address).toBe(`https://qstash.upstash.io/v2/publish/${origin}/api/v1/jobs`);
      wakes.push(headers["Upstash-Delay"]!);
      return Promise.resolve(new Response(null, { status: wakes.length > refusals ? 201 : 503 }));
    });
    for (const [name, value] of Object.entries({ QSTASH_TOKEN: "made-up-token", QSTASH_CURRENT_SIGNING_KEY: signingKey, QSTASH_NEXT_SIGNING_KEY: "made-up-signing-key-2" })) vi.stubEnv(name, value);
    return wakes;
  };
  const withoutQueue = () => {
    for (const name of ["QSTASH_TOKEN", "QSTASH_CURRENT_SIGNING_KEY", "QSTASH_NEXT_SIGNING_KEY"]) vi.stubEnv(name, "");
  };
  const knock = (headers: Record<string, string>) => new Browser().send("POST /jobs", {}, { headers });

  it("wakes the server with a signed message only", async () => {
    const { id } = await buy();
    expect(await refusal(knock({}))).toBe("ACTION_FORBIDDEN");
    const wakes = withQueue();
    try {
      expect(await refusal(knock({}))).toBe("ACTION_FORBIDDEN");
      expect(await refusal(knock({ "Upstash-Signature": signedByQueue("another-signing-key", `${origin}/api/v1/jobs`, "{}") }))).toBe("ACTION_FORBIDDEN");
      expect(about(id)).toEqual([]);
      const signature = signedByQueue(signingKey, `${origin}/api/v1/jobs`, "{}");
      for (let time = 0; time < 2; time += 1) expect((await knock({ "Upstash-Signature": signature })).status).toBe(204);
      expect(about(id)).toHaveLength(1);
      // Nothing waits, so nothing wakes the database again before the next day, when the sale is compared with the company's records.
      expect(wakes).toHaveLength(1);
      expect(Number.parseInt(wakes[0]!)).toBeGreaterThan(23 * 3600);
      // Without a sale since the last comparison, nothing wakes it at all.
      await together(server, async (client) => {
        await client.query("set local session_replication_role = replica");
        await client.query("update app.payments set created_at = created_at - interval '3 days'");
        await client.query("update app.job_clock set wake_at = null, compared_at = now()");
      });
      expect((await knock({ "Upstash-Signature": signature })).status).toBe(204);
      expect(wakes).toHaveLength(1);
    } finally {
      withoutQueue();
    }
  });

  it("is asked for one more wake-up when something waits, however often it is looked at", async () => {
    await buy();
    provider.fails = "before";
    const wakes = withQueue();
    try {
      const { wakeJobs } = await import("../../src/server/jobs/run");
      await wakeJobs();
      expect(wakes).toEqual(["0s"]);
      expect(provider.tried).toBe(0);
      await run();
      await run();
      expect(wakes).toEqual(["0s", expect.stringMatching(/^6[01]s$/)]);
    } finally {
      withoutQueue();
    }
  });

  it("is not needed for an email when it refuses the first wake-up", async () => {
    const { id } = await buy();
    const wakes = withQueue(1);
    try {
      const { wakeJobs } = await import("../../src/server/jobs/run");
      await wakeJobs();
      // The second is for the daily comparison.
      expect(wakes).toEqual(["0s", expect.stringMatching(/^(863[5-9]\d|8640[01])s$/)]);
      expect(about(id)).toHaveLength(1);
    } finally {
      withoutQueue();
    }
  });

  it("is asked again by its own repeat after it refused, so that the email does not wait for the next order", async () => {
    const { id } = await buy();
    provider.fails = "before";
    const wakes = withQueue(1);
    const signature = signedByQueue(signingKey, `${origin}/api/v1/jobs`, "{}");
    try {
      expect((await knock({ "Upstash-Signature": signature })).status).toBe(500);
      expect(await server.sql("select wake_at from app.job_clock")).toEqual([{ wake_at: null }]);
      expect((await knock({ "Upstash-Signature": signature })).status).toBe(204);
      const minute = expect.stringMatching(/^(5\d|6[01])s$/) as string;
      expect(wakes).toEqual([minute, minute]);

      provider.fails = null;
      await server.sql("update app.outbox set due_at = now()");
      expect((await knock({ "Upstash-Signature": signature })).status).toBe(204);
      expect(about(id)).toHaveLength(1);
      expect(wakes).toHaveLength(2);
    } finally {
      withoutQueue();
    }
  });
});

describe("notifications", () => {
  it("belong to one person, newest first, and can be marked as read", async () => {
    const { id: paid } = await buy();
    const { id: waiting } = await reviewed();
    const { items, unreadCount } = await notices(student);
    expect(unreadCount).toBe(2);
    expect(items).toMatchObject([
      { isRead: false, notice: { kind: "orderUnderReview", orderId: waiting } },
      { isRead: false, notice: { kind: "orderPaid", orderId: paid } },
    ]);
    const first = await notices(student, "?locale=zh-HK&limit=1");
    expect(first.unreadCount).toBe(2);
    expect((await notices(student, `?locale=zh-HK&limit=1&cursor=${first.nextCursor}`)).items).toEqual([items[1]]);

    expect(await notices(other)).toEqual({ items: [], nextCursor: null, unreadCount: 0 });
    const mark = (browser: Browser, ids: unknown) => browser.send("POST /notifications/read", { ids });
    expect((await mark(other, [items[0]!.id])).status).toBe(204);
    expect((await notices(student)).unreadCount).toBe(2);
    for (let time = 0; time < 2; time += 1) expect((await mark(student, [items[1]!.id, randomUUID()])).status).toBe(204);
    const after = await notices(student);
    expect(after.items.map(({ isRead }) => isRead)).toEqual([false, true]);
    expect(after.unreadCount).toBe(1);
    expect(await refusal(mark(student, []))).toContain("VALIDATION_FAILED");
    expect(await refusal(mark(new Browser(), [randomUUID()]))).toBe("UNAUTHENTICATED");
  });

  it("say nothing when someone paid twice, because their order stays as it is", async () => {
    const { id } = await buy();
    await together(server, async (client) => {
      const second = await addPayment(client, id);
      await receive(client, second);
      await client.query("select app.review_payment($1, 'paidTwice')", [second]);
    });
    expect((await notices(student)).items).toMatchObject([{ notice: { kind: "orderPaid" } }]);
    expect(await jobs()).toHaveLength(1);
  });
});
