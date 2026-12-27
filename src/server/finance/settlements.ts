import "server-only";
import { createHash } from "node:crypto";
import { sql } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { acceptSettlementRequestSchema, addSettlementRequestSchema, explainProblemRequestSchema, Settlement, SettlementProblem, settlementProblemsResponseSchema, settlementsResponseSchema } from "../../contracts/finance";
import { asSignedIn } from "../database/signed-in";
import { readFile, readWhole } from "../files/files";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { once } from "../publishing/once";
import { readStatement } from "./statement";

/** Statements of the payment company against our ledger. A difference is explained, never made to disappear. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];
type PageQuery = z.infer<typeof pageQuerySchema>;
type Row = Omit<Settlement, "from" | "to" | "receivedAt"> & { readonly fromDay: string; readonly toDay: string; readonly receivedAt: Date };
type ProblemRow = Omit<SettlementProblem, "order"> & { readonly orderId: string | null; readonly orderNumber: string | null; readonly position: number };

const columns = sql`id, version, reference, from_day, to_day, currency, state, lines, paid_cents, refunded_cents, fee_cents, payout_cents, ledger_cents, difference_cents, received_at, accepted_by, can_accept`;
const toSettlement = (row: Row): Settlement => ({
  id: row.id,
  version: row.version,
  reference: row.reference,
  from: row.fromDay,
  to: row.toDay,
  currency: row.currency,
  state: row.state,
  lines: row.lines,
  paidCents: row.paidCents,
  refundedCents: row.refundedCents,
  feeCents: row.feeCents,
  payoutCents: row.payoutCents,
  ledgerCents: row.ledgerCents,
  differenceCents: row.differenceCents,
  receivedAt: row.receivedAt.toISOString(),
  acceptedBy: row.acceptedBy,
  canAccept: row.canAccept,
});
const problemColumns = sql`id, position, why, payment, order_id, order_number, statement_cents, ledger_cents, explanation`;
const toProblem = (row: ProblemRow): SettlementProblem => ({
  id: row.id,
  why: row.why,
  payment: row.payment,
  order: row.orderId === null ? null : { id: row.orderId, number: row.orderNumber! },
  statementCents: row.statementCents,
  ledgerCents: row.ledgerCents,
  explanation: row.explanation,
});

async function findOne(transaction: Database, id: string): Promise<Settlement> {
  const { rows } = await sql<Row>`select ${columns} from app.managed_settlements where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toSettlement(rows[0]);
}

export const readSettlement = (session: Session, id: string): Promise<Settlement> => asSignedIn(session, (transaction) => findOne(transaction, id));

export function listSettlements(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof settlementsResponseSchema>> {
  const cursors = pageCursors("settlements");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select ${columns} from app.managed_settlements where ${after ? sql`(received_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by received_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ receivedAt, id }) => ({ value: receivedAt.getTime(), id }), toSettlement);
  });
}

export async function addSettlement(session: Session, body: z.infer<typeof addSettlementRequestSchema>, key: string): Promise<Settlement> {
  const wrong = () => new ApiError("VALIDATION_FAILED", { fields: [{ path: "fileId", code: "INVALID_FORMAT" }] });
  const file = await readFile(session, body.fileId).catch((error: unknown) => {
    throw error instanceof ApiError && error.code === "NOT_FOUND" ? wrong() : error;
  });
  if (file.purpose !== "settlementStatement" || file.state !== "ready") throw wrong();
  const bytes = await readWhole(session, body.fileId);
  const lines = readStatement(bytes);
  if (!lines) throw wrong();
  const hash = createHash("sha256").update(bytes).digest("hex");
  return asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "settlements.add", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.add_settlement(${body.fileId}, ${hash}, ${body.reference}, ${body.payoutCents}, ${JSON.stringify(lines)}::jsonb, ${requestId()}) as id
      `.execute(transaction);
      return rows[0]!.id;
    });
    return findOne(transaction, id);
  });
}

export function listProblems(session: Session, id: string, { cursor, limit }: PageQuery): Promise<z.infer<typeof settlementProblemsResponseSchema>> {
  const cursors = pageCursors("settlementProblems", id);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    await findOne(transaction, id);
    const { rows } = await sql<ProblemRow>`
      select ${problemColumns} from app.managed_settlement_problems where settlement_id = ${id} and position > ${after?.value ?? 0} order by position limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, (row) => ({ value: row.position, id: row.id }), toProblem);
  });
}

export const explainProblem = (session: Session, id: string, problemId: string, { explanation }: z.infer<typeof explainProblemRequestSchema>): Promise<SettlementProblem> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.explain_problem(${id}, ${problemId}, ${explanation})`.execute(transaction);
    const { rows } = await sql<ProblemRow>`select ${problemColumns} from app.managed_settlement_problems where id = ${problemId}`.execute(transaction);
    return toProblem(rows[0]!);
  });

export const acceptSettlement = (session: Session, id: string, body: z.infer<typeof acceptSettlementRequestSchema>, key: string): Promise<Settlement> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "settlements.accept", key, body: { id, ...body } }, async () => {
      await sql`select app.accept_settlement(${id}, ${body.version}, ${body.note}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findOne(transaction, id);
  });
