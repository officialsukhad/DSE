import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { aiReportsResponseSchema, aiSettingsSchema, finishAiReportRequestSchema, ManagedAi } from "../../contracts/assistant";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { aiProvider } from "./provider";

/** What the owner sees and sets: the switches, the limits, the costs, and the answers to look at. */

async function findManagedAi(transaction: Transaction<PersonTables>): Promise<ManagedAi> {
  const { rows } = await sql<Omit<ManagedAi, "provider" | "canTurnOn" | "spentAsOf">>`select * from app.managed_ai`.execute(transaction);
  if (!rows[0]) throw new ApiError("ACTION_FORBIDDEN");
  return { ...rows[0], provider: readEnv(process.env).AI_PROVIDER ?? "none", canTurnOn: aiProvider() !== null, spentAsOf: new Date().toISOString() };
}
export const readManagedAi = (session: Session): Promise<ManagedAi> => asSignedIn(session, findManagedAi);

export const saveManagedAi = (session: Session, { version, ...content }: z.infer<typeof aiSettingsSchema>): Promise<ManagedAi> =>
  asSignedIn(session, async (transaction) => {
    if ((content.tutorOn || content.draftsOn) && !aiProvider()) throw new ApiError("ACTION_FORBIDDEN");
    await sql`select app.save_ai_settings(${version}, ${JSON.stringify(content)}::jsonb, ${hasProof(session)}, ${requestId()})`.execute(transaction);
    return findManagedAi(transaction);
  });

type ReportRow = Omit<z.infer<typeof aiReportsResponseSchema>["items"][number], "at"> & { readonly at: Date };
/** What waits first, then newest first. */
export function listAiReports(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof aiReportsResponseSchema>> {
  const cursors = pageCursors("aiReports");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<ReportRow & { place: string }>`
      select * from (select *, (case when is_done then 1 else 0 end) * 100000000000000 - (extract(epoch from at) * 1000)::bigint as place from app.managed_ai_reports) reports
      where ${after ? sql`(place, id) > (${after.value}, ${after.id})` : sql`true`} order by place, id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, id }) => ({ value: Number(place), id }), ({ id, at, why, question, answer, isDone }) => ({ id, at: at.toISOString(), why, question, answer, isDone }));
  });
}

export const finishAiReport = (session: Session, id: string, { note }: z.infer<typeof finishAiReportRequestSchema>): Promise<void> =>
  asSignedIn(session, async (transaction) => void (await sql`select app.finish_ai_report(${id}, ${note}, ${requestId()})`.execute(transaction)));
