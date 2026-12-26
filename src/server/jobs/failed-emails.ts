import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { FailedEmail, failedEmailsResponseSchema } from "../../contracts/commerce-staff";
import { asSignedIn } from "../database/signed-in";
import { afterReply } from "../http/after-reply";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { once } from "../publishing/once";
import { wakeJobs } from "./run";

interface Row {
  readonly id: string;
  readonly kind: FailedEmail["kind"];
  readonly createdAt: Date;
  readonly setAsideAt: Date;
  readonly attempts: number;
  readonly problem: string;
  readonly orderId: string | null;
  readonly orderNumber: string | null;
}

/** Emails that the server has stopped trying to send, newest first. The database shows them to Super admins only. */
export function listFailedEmails(
  session: Session,
  { cursor, limit }: z.infer<typeof pageQuerySchema>,
): Promise<z.infer<typeof failedEmailsResponseSchema>> {
  const cursors = pageCursors("failedEmails");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.managed_jobs
      where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toFailedEmail);
  });
}

const toFailedEmail = (row: Row): FailedEmail => ({
  id: row.id,
  kind: row.kind,
  createdAt: row.createdAt.toISOString(),
  failedAt: row.setAsideAt.toISOString(),
  attempts: row.attempts,
  // The log has the exact code. Staff need to know only whether the email may have gone already.
  problem: row.problem === "cutShort" ? "cutShort" : "sendFailed",
  order: row.orderId && row.orderNumber ? { id: row.orderId, number: row.orderNumber } : null,
});

/** Lets the server try again from the start. The note is the reason in the audit log. */
export async function retryEmail(session: Session, id: string, note: string, key: string): Promise<void> {
  await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "emails.retry", key, body: [id, note] }, async () => {
      await sql`select app.retry_job(${id}, ${note}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
      return id;
    }),
  );
  afterReply("jobs.failed", wakeJobs);
}
