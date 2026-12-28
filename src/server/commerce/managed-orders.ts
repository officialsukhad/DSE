import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  ManagedOrder,
  ManagedOrderSummary,
  managedOrdersQuerySchema,
  managedOrdersResponseSchema,
  ManagedPayment,
  managedPaymentsQuerySchema,
  managedPaymentsResponseSchema,
  resolveOrderRequestSchema,
} from "../../contracts/commerce-staff";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { hasProof, type Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { settleRefunds } from "../payments/refunds";
import { once } from "../publishing/once";
import { requestId } from "../http/request-id";
import { forWhom, knownMethod, toIso } from "./orders";
import { setIssuer } from "./rules";
import { madeBetween, matches, studentName, type StudentRow } from "./staff-search";

type SummaryRow = Omit<ManagedOrderSummary, "student" | "createdAt" | "paidAt" | "method"> &
  StudentRow & { readonly personId: string; readonly email: string; readonly createdAt: Date; readonly paidAt: Date | null; readonly method: string | null };

type OrderRow = SummaryRow &
  Pick<ManagedOrder, "version" | "subtotalCents" | "discountCents" | "couponCode" | "lines" | "ledger" | "access" | "receipts" | "refunds" | "reviews" | "actions"> & {
    readonly purpose: NonNullable<ManagedOrder["purpose"]>;
    readonly places: number | null;
    readonly payments: readonly (Omit<ManagedOrder["payments"][number], "method"> & { readonly method: string | null })[];
  };

const toSummary = (row: SummaryRow): ManagedOrderSummary => ({
  id: row.id,
  number: row.number,
  state: row.state,
  student: { id: row.personId, name: studentName(row), email: row.email },
  createdAt: row.createdAt.toISOString(),
  paidAt: row.paidAt?.toISOString() ?? null,
  currency: row.currency,
  totalCents: row.totalCents,
  refundedCents: row.refundedCents,
  method: knownMethod(row.method),
  isDisputed: row.isDisputed,
  needsReview: row.needsReview,
});

const refundedConditions = {
  none: sql`paid_at is not null and refunded_cents = 0`,
  part: sql`refunded_cents > 0 and refunded_cents < total_cents`,
  all: sql`refunded_cents >= total_cents`,
};

/** Every order, newest first, for whoever may see payments. */
export function listManagedOrders(
  session: Session,
  query: z.infer<typeof managedOrdersQuerySchema>,
): Promise<z.infer<typeof managedOrdersResponseSchema>> {
  const { cursor, limit, q, from, to, state, refunded, disputed, needsReview } = query;
  const cursors = pageCursors("managedOrders", q, from, to, state, refunded, disputed, needsReview);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SummaryRow>`
      select * from app.managed_orders orders
      where ${madeBetween({ from, to })}
        and ${state ? sql`state = ${state}` : sql`true`}
        and ${refunded ? refundedConditions[refunded] : sql`true`}
        and ${disputed === undefined ? sql`true` : sql`is_disputed = ${disputed}`}
        and ${needsReview === undefined ? sql`true` : sql`needs_review = ${needsReview}`}
        and ${q ? matches(q, { order: "orders.id", reference: sql`exists (select from app.managed_payments where order_id = orders.id and reference = ${q})` }) : sql`true`}
        and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toSummary);
  });
}

/** One order with its money. If the company still works on a refund of it, our server asks first. */
export async function readManagedOrder(session: Session, id: string): Promise<ManagedOrder> {
  const order = await asSignedIn(session, (transaction) => findOrder(transaction, id));
  if (!order.refunds.some(({ state }) => state === "processing")) return order;
  await settleRefunds(id);
  return asSignedIn(session, (transaction) => findOrder(transaction, id));
}

async function findOrder(transaction: Transaction<PersonTables>, id: string): Promise<ManagedOrder> {
  const { rows } = await sql<OrderRow>`
    select orders.*,
      (
        select jsonb_agg(jsonb_build_object(
          'id', lines.id, 'title', jsonb_build_object('en', lines.title_en, 'zh-HK', lines.title_zh), 'type', lines.type,
          'batches', coalesce((
            select jsonb_agg(jsonb_build_object(
              'courseTitle', jsonb_build_object('en', title_en, 'zh-HK', title_zh),
              'title', jsonb_build_object('en', batch_title_en, 'zh-HK', batch_title_zh),
              'startsAt', starts_at
            ) order by position)
            from app.managed_order_courses where line_id = lines.id and batch_id is not null
          ), '[]'),
          'priceCents', lines.price_cents, 'discountCents', lines.discount_cents, 'refundedCents', lines.refunded_cents
        ) order by lines.position)
        from app.managed_order_lines lines where lines.order_id = orders.id
      ) as lines,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'state', state, 'method', method, 'currency', coalesce(received_currency, currency),
          'amountCents', coalesce(received_cents, amount_cents), 'reference', reference, 'createdAt', created_at, 'updatedAt', updated_at
        ) order by created_at, id)
        from app.managed_payments payments where payments.order_id = orders.id
      ), '[]') as payments,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'at', recorded_at, 'kind', kind, 'currency', currency, 'amountCents', amount_cents, 'reference', reference
        ) order by recorded_at, id)
        from app.managed_ledger ledger where ledger.order_id = orders.id
      ), '[]') as ledger,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'courseId', courses.course_id, 'title', jsonb_build_object('en', courses.title_en, 'zh-HK', courses.title_zh),
          'state', access.state, 'startsAt', access.starts_at, 'endsAt', access.ends_at
        ) order by lines.position, courses.position)
        from app.managed_access access
        join app.managed_order_courses courses on courses.line_id = access.line_id and courses.course_id = access.course_id
        join app.managed_order_lines lines on lines.id = access.line_id
        where lines.order_id = orders.id
      ), '[]') as access,
      coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'number', number, 'kind', kind, 'issuedAt', issued_at) order by issued_at, id)
        from app.managed_receipts receipts where receipts.order_id = orders.id
      ), '[]') as receipts,
      coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'state', state, 'amountCents', amount_cents, 'requestedAt', requested_at) order by requested_at, id)
        from app.managed_refunds refunds where refunds.order_id = orders.id
      ), '[]') as refunds,
      coalesce((
        select jsonb_agg(jsonb_build_object('paymentId', payment_id, 'reason', reason, 'since', since, 'actions', actions) order by since, payment_id)
        from app.managed_reviews reviews where reviews.order_id = orders.id
      ), '[]') as reviews,
      case when app.can_start_refund(orders.id) then array['startRefund'] else '{}' end as actions
    from app.managed_orders orders where id = ${id}
  `.execute(transaction);
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  return {
    ...toSummary(row),
    version: row.version,
    subtotalCents: row.subtotalCents,
    discountCents: row.discountCents,
    couponCode: row.couponCode,
    lines: row.lines.map((line) => ({ ...line, batches: line.batches.map((batch) => ({ ...batch, startsAt: toIso(batch.startsAt) })) })),
    payments: row.payments.map((payment) => ({
      ...payment,
      method: knownMethod(payment.method),
      createdAt: toIso(payment.createdAt),
      updatedAt: toIso(payment.updatedAt),
    })),
    ledger: row.ledger.map((entry) => ({ ...entry, at: toIso(entry.at) })),
    access: row.access.map((access) => ({ ...access, startsAt: toIso(access.startsAt), endsAt: toIso(access.endsAt) })),
    receipts: row.receipts.map((receipt) => ({ ...receipt, issuedAt: toIso(receipt.issuedAt) })),
    refunds: row.refunds.map((refund) => ({ ...refund, requestedAt: toIso(refund.requestedAt) })),
    reviews: row.reviews.map((review) => ({ ...review, since: toIso(review.since) })),
    ...forWhom(row),
    actions: row.actions,
  };
}

/** Decides about a payment that arrived and bought nothing: give the courses after all, or start paying it back. */
export async function resolveOrder(
  session: Session,
  id: string,
  request: z.infer<typeof resolveOrderRequestSchema>,
  key: string,
): Promise<ManagedOrder> {
  const { paymentId, decision, version, note } = request;
  const order = await asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "orders.resolve", key, body: [id, request] }, async () => {
      await setIssuer(transaction);
      await sql`
        select app.resolve_payment(${id}, ${paymentId}, ${decision}, ${version}, ${note}, ${hasProof(session)}, ${requestId()})
      `.execute(transaction);
      return id;
    });
    return findOrder(transaction, id);
  });
  afterReply("jobs.failed", wakeJobs);
  return order;
}

type PaymentRow = Omit<ManagedPayment, "order" | "studentName" | "createdAt" | "updatedAt" | "method"> &
  StudentRow & { readonly orderId: string; readonly orderNumber: string; readonly createdAt: Date; readonly updatedAt: Date; readonly method: string | null };

/** Every try at paying, newest first. */
export function listManagedPayments(
  session: Session,
  { cursor, limit, q, from, to, state, method }: z.infer<typeof managedPaymentsQuerySchema>,
): Promise<z.infer<typeof managedPaymentsResponseSchema>> {
  const cursors = pageCursors("managedPayments", q, from, to, state, method);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<PaymentRow>`
      select * from (
        select payments.id, payments.state, payments.method, coalesce(received_currency, payments.currency) as currency,
          coalesce(received_cents, payments.amount_cents) as amount_cents, payments.reference, payments.created_at, payments.updated_at,
          payments.order_id, orders.number as order_number, first_name, last_name, name_order, email
        from app.managed_payments payments join app.managed_orders orders on orders.id = payments.order_id
      ) payments
      where ${madeBetween({ from, to })}
        and ${state ? sql`state = ${state}` : sql`true`}
        and ${method ? sql`method = ${method}` : sql`true`}
        and ${q ? matches(q, { order: "order_id", reference: sql`reference = ${q}` }) : sql`true`}
        and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toPayment);
  });
}

const toPayment = (row: PaymentRow): ManagedPayment => ({
  id: row.id,
  state: row.state,
  method: knownMethod(row.method),
  currency: row.currency,
  amountCents: row.amountCents,
  reference: row.reference,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  order: { id: row.orderId, number: row.orderNumber },
  studentName: studentName(row),
});
