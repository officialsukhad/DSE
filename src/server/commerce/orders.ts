import "server-only";
import { sql, type RawBuilder } from "kysely";
import type { z } from "zod";
import {
  type orderPurposes,
  paymentMethods,
  type Order,
  type ordersQuerySchema,
  type ordersResponseSchema,
  type OwnedCourse,
  type ownedCoursesResponseSchema,
  type PaymentMethod,
} from "../../contracts/commerce";
import type { PublicPage } from "../../contracts/site-content";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { askAbout } from "../payments/records";
import { settleRefunds } from "../payments/refunds";
import { leastMinutesToPay } from "./rules";

/** The company is asked about one payment at most this often, however many pages are waiting. */
const checkEverySeconds = 10;

type Dates<Keys extends string> = { readonly [Key in Keys]: Date };

type SummaryRow = Pick<Order, "id" | "number" | "state" | "currency" | "subtotalCents" | "discountCents" | "totalCents" | "refundedCents"> &
  Dates<"createdAt"> & { readonly paidAt: Date | null };

type OrderRow = SummaryRow &
  Dates<"payBefore"> & {
    readonly couponCode: string | null;
    readonly purpose: (typeof orderPurposes)[number];
    readonly places: number | null;
    readonly payment: { readonly state: NonNullable<Order["payment"]>["state"]; readonly method: string | null } | null;
    readonly isProcessing: boolean;
    readonly hasPage: boolean;
    readonly hasTime: boolean;
    readonly receipts: Order["receipts"];
    readonly lines: Order["lines"];
    readonly refunds: Order["refunds"];
  };

/** A time inside JSON of the database, as the replies write it. */
export const toIso = (time: string): string => new Date(time).toISOString();

/** A title or timetable in the language of the reader, from a pair of columns. */
const inLocale = (locale: Locale, name: string): RawBuilder<string> => sql.ref(`${name}_${locale === "en" ? "en" : "zh"}`);

const summaryColumns = sql`orders.id, orders.number, orders.state, orders.currency, orders.subtotal_cents, orders.discount_cents,
  orders.total_cents, orders.refunded_cents, orders.created_at, orders.paid_at, orders.purpose, orders.places`;

const toSummary = ({ id, number, state, currency, subtotalCents, discountCents, totalCents, refundedCents, createdAt, paidAt }: SummaryRow) => ({
  id,
  number,
  state,
  createdAt: createdAt.toISOString(),
  paidAt: paidAt?.toISOString() ?? null,
  currency,
  subtotalCents,
  discountCents,
  totalCents,
  refundedCents,
});

/** The student's own orders, newest first. */
export function listOrders(
  session: Session,
  { locale, cursor, limit }: z.infer<typeof ordersQuerySchema>,
): Promise<z.infer<typeof ordersResponseSchema>> {
  const cursors = pageCursors("orders");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SummaryRow & { titles: string[] }>`
      select ${summaryColumns}, (
        select jsonb_agg(${inLocale(locale, "lines.title")} order by lines.position) from app.my_order_lines lines where lines.order_id = orders.id
      ) as titles
      from app.my_orders orders
      where ${after ? sql`(orders.created_at, orders.id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by orders.created_at desc, orders.id desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), ({ titles, ...row }) => ({ ...toSummary(row), titles }));
  });
}

/**
 * One of the student's own orders. If its payment or a refund is not finished, our server asks the payment company first, so a lost
 * message delays nobody. What the student's browser says about it never counts.
 */
export async function readOrder(session: Session, orderId: string, locale: Locale): Promise<Order> {
  const due = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ payment: { paymentId: string; reference: string | null } | null; hasRefund: boolean }>`
      select app.payment_to_check(${orderId}, ${`${checkEverySeconds} seconds`}::interval) as payment,
        exists (select from app.my_refunds where order_id = ${orderId} and state = 'processing') as has_refund
    `.execute(transaction);
    return rows[0]!;
  });
  if (due.payment) await askAbout(due.payment);
  if (due.hasRefund) await settleRefunds(orderId);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<OrderRow>`
      select ${summaryColumns}, orders.coupon_code, orders.pay_before,
        orders.pay_before >= clock_timestamp() + ${`${leastMinutesToPay} minutes`}::interval as has_time,
        coalesce(payment.state = 'processing', false) as is_processing,
        coalesce(payment.state = 'pending' and payment.closes_at > clock_timestamp(), false) as has_page,
        case when payment.id is not null then jsonb_build_object('state', payment.state, 'method', payment.method) end as payment,
        coalesce((
          select jsonb_agg(jsonb_build_object('id', id, 'number', number, 'kind', kind, 'issuedAt', issued_at) order by issued_at, id)
          from app.my_receipts receipts where receipts.order_id = orders.id
        ), '[]') as receipts,
        (
          select jsonb_agg(jsonb_build_object(
            'id', lines.id,
            'slug', (select slug from app.public_courses courses where courses.id = lines.course_id),
            'title', ${inLocale(locale, "lines.title")},
            'type', lines.type,
            'artwork', lines.artwork,
            'accessDays', lines.access_days,
            'batches', coalesce((
              select jsonb_agg(jsonb_build_object(
                'courseTitle', ${inLocale(locale, "given.title")},
                'title', ${inLocale(locale, "given.batch_title")},
                'timetable', ${inLocale(locale, "given.timetable")},
                'startsAt', given.starts_at
              ) order by given.position)
              from app.my_order_courses given where given.line_id = lines.id and given.batch_id is not null
            ), '[]'),
            'priceCents', lines.price_cents,
            'discountCents', lines.discount_cents,
            'refundedCents', lines.refunded_cents,
            'canAskRefund', lines.can_ask_refund
          ) order by lines.position)
          from app.my_order_lines lines where lines.order_id = orders.id
        ) as lines,
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', id, 'state', state, 'lineIds', line_ids, 'reason', reason, 'amountCents', amount_cents, 'message', message,
            'requestedAt', requested_at, 'endedAt', ended_at
          ) order by requested_at, id)
          from app.my_refunds refunds where refunds.order_id = orders.id
        ), '[]') as refunds
      from app.my_orders orders
      left join lateral (
        select * from app.my_payments payments where payments.order_id = orders.id order by payments.created_at desc, payments.id desc limit 1
      ) payment on true
      where orders.id = ${orderId}
    `.execute(transaction);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    return toOrder(rows[0]);
  });
}

/**
 * The refund terms that one of the student's own orders was made under, in the shape of the public page. They stay
 * readable after a newer version is published, or the page is withdrawn.
 */
export function readRefundTerms(session: Session, orderId: string, locale: Locale): Promise<PublicPage> {
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Pick<PublicPage, "title" | "summary" | "body"> & { number: number } & Dates<"publicFrom">>`
      select number, public_from, content -> 'title' ->> ${locale}::text as title,
        content -> 'summary' ->> ${locale}::text as summary, content -> 'body' -> ${locale}::text as body
      from app.my_refund_terms where order_id = ${orderId}
    `.execute(transaction);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    const { number, publicFrom, ...text } = rows[0];
    return { key: "refunds", ...text, version: number, updatedAt: publicFrom.toISOString() };
  });
}

function toOrder(row: OrderRow): Order {
  const isWaiting = row.state === "awaitingPayment";
  return {
    ...toSummary(row),
    lines: row.lines.map((line) => ({
      ...line,
      batches: line.batches.map((batch) => ({ ...batch, startsAt: toIso(batch.startsAt) })),
    })),
    couponCode: row.couponCode,
    ...forWhom(row),
    payBefore: isWaiting ? row.payBefore.toISOString() : null,
    payment: row.payment && { state: row.payment.state, method: knownMethod(row.payment.method) },
    canPay: isWaiting && !row.isProcessing && (row.hasPage || row.hasTime),
    canCancel: isWaiting && !row.isProcessing,
    receipts: row.receipts.map((receipt) => ({ ...receipt, issuedAt: toIso(receipt.issuedAt) })),
    refunds: row.refunds.map((refund) => ({
      ...refund,
      requestedAt: toIso(refund.requestedAt),
      endedAt: refund.endedAt && toIso(refund.endedAt),
    })),
  };
}

/** Left out for the student who ordered. */
export const forWhom = ({ purpose, places }: Pick<OrderRow, "purpose" | "places">): Pick<Order, "purpose" | "places"> => (purpose === "own" ? {} : { purpose, ...(places !== null && { places }) });

export const knownMethod = (method: string | null): PaymentMethod | null => paymentMethods.find((known) => known === method) ?? null;

interface OwnedRow extends Dates<"startsAt" | "endsAt"> {
  readonly courseId: string;
  readonly slug: string | null;
  readonly title: string;
  readonly type: OwnedCourse["type"];
  readonly artwork: OwnedCourse["artwork"];
  readonly state: OwnedCourse["state"];
  readonly batchTitle: string | null;
  readonly timetable: string | null;
  readonly batchStartsAt: Date | null;
  readonly place: string;
}

/** What the student has: active first, then upcoming, then ended. In each, the one that ends last comes first. */
export function listOwnedCourses(
  session: Session,
  { locale, cursor, limit }: z.infer<typeof ordersQuerySchema>,
): Promise<z.infer<typeof ownedCoursesResponseSchema>> {
  const cursors = pageCursors("myCourses");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<OwnedRow>`
      select * from (
        select course_id, slug, ${inLocale(locale, "title")} as title, type, artwork, state, starts_at, ends_at,
          ${inLocale(locale, "batch_title")} as batch_title, ${inLocale(locale, "timetable")} as timetable, batch_starts_at,
          -- One number for the whole order: the state first, then the latest end.
          rank::bigint * 100000000000000 - (extract(epoch from ends_at) * 1000)::bigint as place
        from app.my_courses
      ) courses
      where ${after ? sql`(place, course_id) > (${after.value}, ${after.id})` : sql`true`}
      order by place, course_id
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, courseId }) => ({ value: Number(place), id: courseId }), toOwned);
  });
}

const toOwned = ({ courseId, slug, title, type, artwork, state, startsAt, endsAt, batchTitle, timetable, batchStartsAt }: OwnedRow): OwnedCourse => ({
  courseId,
  slug,
  title,
  type,
  artwork,
  state,
  startsAt: startsAt.toISOString(),
  endsAt: endsAt.toISOString(),
  batch: batchStartsAt && { title: batchTitle!, timetable: timetable!, startsAt: batchStartsAt.toISOString() },
});
