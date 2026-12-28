import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { Dispute, disputeEvidenceRequestSchema, disputeNoteRequestSchema, disputesQuerySchema, disputesResponseSchema } from "../../contracts/finance";
import { CompanyRefused } from "../companies/guarded";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { paymentCompany, type DisputeEvidence } from "../payments/company";
import { once } from "../publishing/once";
import { traced } from "../tracing";

/** Payments that a payer questioned with their bank. The company opens and decides them, and Finance answers once. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];
type Row = Omit<Dispute, "order" | "openedAt" | "answerBy" | "triedWords"> & { readonly triedWords: string | null; readonly orderId: string; readonly orderNumber: string; readonly openedAt: Date; readonly answerBy: Date | null };

const columns = sql`id, version, order_id, order_number, method, amount_cents, state, reason, opened_at, answer_by, facts, notes, can_send_evidence, tried_words`;
const toDispute = (row: Row): Dispute => ({
  id: row.id,
  version: row.version,
  order: { id: row.orderId, number: row.orderNumber },
  method: row.method,
  amountCents: row.amountCents,
  state: row.state,
  reason: row.reason,
  openedAt: row.openedAt.toISOString(),
  answerBy: row.answerBy?.toISOString() ?? null,
  facts: row.facts,
  notes: row.notes,
  canSendEvidence: row.canSendEvidence,
  ...(row.triedWords !== null && { triedWords: row.triedWords }),
});

async function findOne(transaction: Database, id: string): Promise<Dispute> {
  const { rows } = await sql<Row>`select ${columns} from app.managed_disputes where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toDispute(rows[0]);
}

export const readDispute = (session: Session, id: string): Promise<Dispute> => asSignedIn(session, (transaction) => findOne(transaction, id));

export function listDisputes(session: Session, { state, cursor, limit }: z.infer<typeof disputesQuerySchema>): Promise<z.infer<typeof disputesResponseSchema>> {
  const cursors = pageCursors("disputes", state);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select ${columns} from app.managed_disputes
      where ${state ? sql`state = ${state}` : sql`true`} and ${after ? sql`(opened_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by opened_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ openedAt, id }) => ({ value: openedAt.getTime(), id }), toDispute);
  });
}

export const addDisputeNote = (session: Session, id: string, body: z.infer<typeof disputeNoteRequestSchema>, key: string): Promise<Dispute> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "disputes.note", key, body: { id, ...body } }, async () => {
      const { rows } = await sql<{ id: string }>`select app.add_dispute_note(${id}, ${body.text}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findOne(transaction, id);
  });

/**
 * What is sent is kept first, and the company takes it once however often it is sent. If its answer was lost, the
 * dispute still says that nothing was sent, and the same words send it again. Other words are refused until then. If the company
 * refuses them for certain, other words can be sent.
 */
export async function sendEvidence(session: Session, id: string, { version, words }: z.infer<typeof disputeEvidenceRequestSchema>): Promise<Dispute> {
  const evidence = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ evidence: DisputeEvidence | null }>`select app.prepare_evidence(${id}, ${version}, ${words}, ${hasProof(session)}) as evidence`.execute(transaction);
    return rows[0]!.evidence;
  });
  if (evidence) {
    const company = paymentCompany();
    if (!company) throw new ApiError("FEATURE_UNAVAILABLE");
    try {
      await traced("payments.sendEvidence", () => company.sendEvidence(evidence));
    } catch (error) {
      if (!(error instanceof CompanyRefused)) throw new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
      // It has nothing from us, so the words are free again.
      await asSignedIn(session, (transaction) => sql`select app.evidence_refused(${id}, ${evidence.words}, ${requestId()})`.execute(transaction));
      throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "words", code: "INVALID_FORMAT" }] });
    }
  }
  return asSignedIn(session, async (transaction) => {
    if (evidence) await sql`select app.evidence_sent(${id}, ${requestId()})`.execute(transaction);
    return findOne(transaction, id);
  });
}
