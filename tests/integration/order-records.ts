import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import type { ContentDraft, CourseDraft } from "../../src/contracts/publishing";
import { withClient } from "../../scripts/db/bootstrap";
import type { TestServer } from "./browser";
import { contentDrafts } from "../support/catalogue-examples";
import { exampleReceipt } from "../support/commerce-examples";
import { courseLike } from "./publishing-people";

/** Arranges orders and payments as the owner of the tables, before any request can make one. */

/** Everything in one transaction, as the server does. The checks at its end then run. */
export function together<Result>(server: TestServer, work: (client: Client) => Promise<Result>): Promise<Result> {
  const inside = new URL(server.database.admin);
  inside.pathname = server.database.migration.pathname;
  return withClient(inside, async (client) => {
    await client.query("begin");
    await client.query("select set_config('app.receipt_issuer', $1, true)", [JSON.stringify(exampleReceipt.issuer)]);
    const result = await work(client);
    await client.query("commit");
    return result;
  });
}

export async function student(server: TestServer): Promise<string> {
  const id = randomUUID();
  await server.sql("insert into identity.users (id, email) values ($1, $2)", [id, `${id}@example.invalid`]);
  await server.sql("insert into app.workspace_access values ($1, 'student')", [id]);
  await server.sql("insert into app.profiles (person_id, first_name, name_order) values ($1, 'Made Up', 'firstNameFirst')", [id]);
  return id;
}

/** A course that visitors can see, without the steps that staff take. */
export async function publicCourse(server: TestServer, changes: Partial<CourseDraft> = {}): Promise<string> {
  const id = randomUUID();
  await together(server, async (client) => {
    await client.query("insert into app.courses (id, slug, first_public_at) values ($1, $2, now())", [id, `course-${id}`]);
    await client.query(
      "insert into app.course_versions (course_id, number, state, public_from, content, editors) values ($1, 1, 'published', now(), $2, '{}')",
      [id, courseLike(`course-${id}`, changes)],
    );
  });
  return id;
}

const day = 24 * 60 * 60 * 1000;
export const inDays = (days: number) => new Date(Date.now() + days * day).toISOString();

/** A batch that visitors can see, open for the next ten days unless the changes say otherwise. */
export async function publicBatch(server: TestServer, course: string, changes: Partial<ContentDraft<"batches">> = {}): Promise<string> {
  const id = randomUUID();
  await server.sql("insert into app.content_items (id, kind, first_public_at) values ($1, 'batches', now())", [id]);
  await server.sql("insert into app.content_versions (item_id, number, state, public_from, content) values ($1, 1, 'published', now(), $2)", [
    id,
    { ...contentDrafts.batches, courseId: course, startsAt: inDays(11), enrolmentClosesAt: inDays(10), ...changes },
  ]);
  return id;
}

/** Nothing is sold without published refund terms. */
export const publishRefundTerms = (server: TestServer) =>
  server.sql(`update app.content_versions set state = 'published', public_from = now()
    where item_id = (select id from app.content_items where kind = 'pages' and slug = 'refunds')`);

export interface CouponChanges {
  readonly percent?: number;
  readonly amount?: number;
  readonly startsAt?: string;
  readonly endsAt?: string;
  readonly most?: number;
  readonly mostEach?: number;
  readonly courses?: readonly string[];
  readonly worksOnBundles?: boolean;
  readonly isPaused?: boolean;
}

export async function coupon(server: TestServer, code: string, { amount, percent = amount ? undefined : 10, ...changes }: CouponChanges = {}) {
  await server.sql(
    `insert into app.coupons (code, name, percent, amount_cents, starts_at, ends_at, maximum_uses, maximum_uses_each, course_ids, works_on_bundles, is_paused)
      values ($1, 'Made up', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      code, percent ?? null, amount ?? null, changes.startsAt ?? inDays(-1), changes.endsAt ?? inDays(1), changes.most ?? null,
      changes.mostEach ?? 1, changes.courses ?? null, changes.worksOnBundles ?? true, changes.isPaused ?? false,
    ],
  );
}

export interface Line {
  readonly course: string;
  readonly price?: number;
  readonly discount?: number;
  /** For a bundle. Otherwise the line gives its own course. */
  readonly gives?: readonly string[];
  /** When its batch starts, for a course with one. */
  readonly startsAt?: Date;
}

export async function addOrder(client: Client, person: string, lines: readonly Line[], changes: { total?: number } = {}) {
  const priced = lines.map((line) => ({ price: 63_000, discount: 0, gives: [line.course], ...line }));
  const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);
  const subtotal = changes.total ?? sum(priced.map(({ price }) => price));
  const { rows } = await client.query<{ id: string }>(
    `insert into app.orders (person_id, first_name, name_order, email, locale, subtotal_cents, discount_cents, refund_terms,
        request_key, request_fingerprint, pay_before, held_until)
      values ($1, 'Made Up', 'firstNameFirst', 'made-up@example.invalid', 'en', $2, $3, 1, $4, 'made-up',
        now() + interval '30 minutes', now() + interval '30 minutes') returning id`,
    [person, subtotal, sum(priced.map(({ discount }) => discount)), randomUUID()],
  );
  const order = rows[0]!.id;
  const lineIds: string[] = [];
  for (const [index, { course, price, discount, gives, startsAt }] of priced.entries()) {
    const added = await client.query<{ id: string }>(
      `insert into app.order_lines (order_id, position, course_id, course_number, title_en, title_zh, type, artwork, access_days, price_cents, discount_cents)
        values ($1, $2, $3, 1, 'Made up', '虛構', 'fullSyllabus', 'mathematics', 365, $4, $5) returning id`,
      [order, index + 1, course, price, discount],
    );
    lineIds.push(added.rows[0]!.id);
    for (const [place, given] of gives.entries()) {
      const batch = startsAt && (await client.query<{ id: string }>("insert into app.content_items (kind) values ('batches') returning id")).rows[0]!.id;
      await client.query(
        `insert into app.order_courses (line_id, course_id, position, title_en, title_zh, batch_id, batch_title_en, batch_title_zh, timetable_en, timetable_zh, starts_at)
          values ($1, $2, $3, 'Made up', '虛構', $4, $5, $5, $5, $5, $6)`,
        [lineIds[index], given, place + 1, batch ?? null, batch ? "Made up" : null, startsAt ?? null],
      );
    }
  }
  return { id: order, lineIds };
}

export async function addPayment(client: Client, order: string): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into app.payments (order_id, provider, amount_cents, closes_at)
      select id, 'simulated', total_cents, now() + interval '25 minutes' from app.orders where id = $1 returning id`,
    [order],
  );
  return rows[0]!.id;
}

/** Money arrives. The caller then says what it bought. */
export async function receive(client: Client, payment: string, cents = 63_000, currency = "HKD"): Promise<void> {
  await client.query("select app.receive_payment($1, $2, $3, $4, 'visa')", [payment, currency, cents, `made-up-${payment}`]);
}

export async function pay(client: Client, payment: string, cents = 63_000): Promise<void> {
  await receive(client, payment, cents);
  await client.query("select app.buy_order($1)", [payment]);
}

export function paidOrder(server: TestServer, person: string, lines: readonly Line[]) {
  return together(server, async (client) => {
    const order = await addOrder(client, person, lines);
    const payment = await addPayment(client, order.id);
    await pay(client, payment, lines.reduce((total, { price = 63_000, discount = 0 }) => total + price - discount, 0));
    return { ...order, payment };
  });
}
