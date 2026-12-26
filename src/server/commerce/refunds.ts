import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { askRefundRequestSchema } from "../../contracts/commerce";
import type {
  ManagedRefund,
  ManagedRefundSummary,
  managedRefundsQuerySchema,
  managedRefundsResponseSchema,
  RefundActionRequest,
  startRefundRequestSchema,
} from "../../contracts/commerce-staff";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { displayName } from "../identity/details";
import { hasProof, type Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { settleRefunds } from "../payments/refunds";
import { once } from "../publishing/once";
import { requestId } from "../http/request-id";
import { toIso } from "./orders";
import { secondApprovalAboveCents } from "./rules";
import { matches, studentName, type StudentRow } from "./staff-search";

/** The student asks for whole courses back. Finance decides the amounts. */
export async function askRefund(
  session: Session,
  orderId: string,
  request: z.infer<typeof askRefundRequestSchema>,
  key: string,
): Promise<void> {
  const { lineIds, reason, details } = request;
  await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "refunds.ask", key, body: [orderId, request] }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.ask_refund(${orderId}, ${lineIds}::uuid[], ${reason}, ${details}) as id
      `.execute(transaction);
      return rows[0]!.id;
    }),
  );
}

export async function withdrawRefund(session: Session, orderId: string, refundId: string): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.withdraw_refund(${orderId}, ${refundId})`.execute(transaction));
}

type SummaryRow = Pick<ManagedRefundSummary, "id" | "state" | "currency" | "amountCents"> &
  StudentRow & { readonly orderId: string; readonly orderNumber: string; readonly requestedAt: Date };

type RefundRow = SummaryRow &
  Pick<ManagedRefund, "version" | "isDisputed" | "reason" | "details" | "message" | "actions" | "lines"> & {
    readonly paymentId: string;
    readonly paymentReference: string | null;
    readonly paymentCents: number;
    readonly paymentPaidAt: Date;
    readonly history: readonly (Omit<ManagedRefund["history"][number], "byName"> & { readonly by: StudentRow | null })[];
  };

const toSummary = ({ id, state, orderId, orderNumber, currency, amountCents, requestedAt, ...student }: SummaryRow): ManagedRefundSummary => ({
  id,
  state,
  order: { id: orderId, number: orderNumber },
  studentName: studentName(student),
  currency,
  amountCents,
  requestedAt: requestedAt.toISOString(),
});

/** Those waiting for a decision, oldest first, then the rest, newest first. */
export function listManagedRefunds(
  session: Session,
  { cursor, limit, q, state }: z.infer<typeof managedRefundsQuerySchema>,
): Promise<z.infer<typeof managedRefundsResponseSchema>> {
  const cursors = pageCursors("managedRefunds", q, state);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SummaryRow & { place: string }>`
      select * from (
        select refunds.*, case when is_waiting then 0 else 20000000000000 end
          + case when is_waiting then 1 else -1 end * (extract(epoch from requested_at) * 1000)::bigint as place
        from app.managed_refunds refunds
        where ${state ? sql`state = ${state}` : sql`true`}
          and ${q ? matches(q, { order: "order_id", reference: sql`payment_reference = ${q}` }) : sql`true`}
      ) refunds
      where ${after ? sql`(place, id) > (${after.value}, ${after.id})` : sql`true`}
      order by place, id
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, id }) => ({ value: Number(place), id }), toSummary);
  });
}

/** One refund. If the company still works on it, our server asks first, so a lost message delays nobody. */
export async function readManagedRefund(session: Session, id: string): Promise<ManagedRefund> {
  const refund = await asSignedIn(session, (transaction) => findRefund(transaction, id));
  if (refund.state !== "processing") return refund;
  await settleRefunds(refund.order.id);
  return asSignedIn(session, (transaction) => findRefund(transaction, id));
}

async function findRefund(transaction: Transaction<PersonTables>, id: string): Promise<ManagedRefund> {
  const { rows } = await sql<RefundRow>`
    select refunds.*,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'lineId', line_id, 'title', jsonb_build_object('en', title_en, 'zh-HK', title_zh), 'paidCents', paid_cents,
          'leftCents', left_cents, 'amountCents', amount_cents
        ) order by position)
        from app.managed_refund_lines where refund_id = refunds.id
      ), '[]') as lines,
      (
        select jsonb_agg(jsonb_build_object(
          'at', at, 'action', action, 'note', note,
          'by', case when first_name is not null then jsonb_build_object('firstName', first_name, 'lastName', last_name, 'nameOrder', name_order) end
        ) order by id)
        from app.managed_refund_history where refund_id = refunds.id
      ) as history
    from app.managed_refunds refunds where id = ${id}
  `.execute(transaction);
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  return {
    ...toSummary(row),
    version: row.version,
    payment: { id: row.paymentId, reference: row.paymentReference, amountCents: row.paymentCents, paidAt: row.paymentPaidAt.toISOString() },
    isDisputed: row.isDisputed,
    reason: row.reason,
    details: row.details,
    lines: row.lines,
    secondApprovalAboveCents,
    message: row.message,
    history: row.history.map(({ at, action, by, note }) => ({
      at: toIso(at),
      action,
      byName: by && displayName(by, by.nameOrder),
      note,
    })),
    actions: row.actions,
  };
}

/** Staff pay back courses without a request. Someone else has to agree before any money moves. */
export async function startRefund(session: Session, request: z.infer<typeof startRefundRequestSchema>, key: string): Promise<ManagedRefund> {
  const { orderId, lines, note, message } = request;
  return asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "refunds.start", key, body: request }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.start_refund(${orderId}, ${JSON.stringify(lines)}::jsonb, ${note}, ${message}, ${hasProof(session)}, ${requestId()}) as id
      `.execute(transaction);
      return rows[0]!.id;
    });
    return findRefund(transaction, id);
  });
}

/** One decision. The company is asked only after it is saved, so a lost reply can never lose the decision or repeat it. */
export async function actOnRefund(session: Session, id: string, request: RefundActionRequest, key: string): Promise<ManagedRefund> {
  const { action, version, note } = request;
  const lines = action === "approve" ? JSON.stringify(request.lines) : null;
  const message = "message" in request ? request.message : null;
  await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "refunds.act", key, body: [id, request] }, async () => {
      await sql`
        select app.act_on_refund(${id}, ${action}, ${version}, ${lines}::jsonb, ${note}, ${message}, ${secondApprovalAboveCents},
          ${hasProof(session)}, ${requestId()})
      `.execute(transaction);
      return id;
    }),
  );
  // Tells the student about a refusal, and makes sure that a refund on its way is looked at again.
  afterReply("jobs.failed", wakeJobs);
  return readManagedRefund(session, id);
}
