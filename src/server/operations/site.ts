import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { auditQuerySchema, auditResponseSchema, AuditEntry, PermissionTable, SiteSettings } from "../../contracts/operations";
import { permissions } from "../../contracts/permissions";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { holdersOf } from "../identity/permissions";
import { hasProof, type Session } from "../identity/session";

/** The record of changes, who may do what, and the settings of the site. */

/** Every entry has its own number, so nothing ever ties, and a cursor needs only that. */
const noTie = "00000000-0000-4000-8000-000000000000";

export function readAuditLog(session: Session, { actorId, action, aboutId, from, to, cursor, limit }: z.infer<typeof auditQuerySchema>): Promise<z.infer<typeof auditResponseSchema>> {
  const cursors = pageCursors("auditLog", actorId, action, aboutId, from, to);
  const after = cursors.read(cursor);
  type Row = Pick<AuditEntry, "id" | "action" | "reason" | "requestId"> & { readonly recordedAt: Date; readonly actorId: string | null; readonly actorName: string | null; readonly about: string | null; readonly changes: string };
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select id::text as id, recorded_at, actor_id, actor_name, action, about::text as about, reason, request_id, changes::text as changes from app.audit_log
      where ${after ? sql`id < ${after.value}` : sql`true`} and ${actorId ? sql`actor_id = ${actorId}` : sql`true`}
        and ${action ? sql`starts_with(action, ${action})` : sql`true`} and ${aboutId ? sql`(subject_id = ${aboutId} or record_id = ${aboutId})` : sql`true`}
        and ${from ? sql`recorded_at >= app.start_of_day(${from}::date)` : sql`true`} and ${to ? sql`recorded_at < app.start_of_day(${to}::date + 1)` : sql`true`}
      order by audit_log.id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ id }) => ({ value: Number(id), id: noTie }), (row): AuditEntry => ({
      id: row.id,
      at: row.recordedAt.toISOString(),
      actor: row.actorId === null ? null : { id: row.actorId, name: row.actorName },
      action: row.action,
      about: row.about && (JSON.parse(row.about) as NonNullable<AuditEntry["about"]>) || null,
      reason: row.reason,
      requestId: row.requestId,
      changes: JSON.parse(row.changes) as AuditEntry["changes"],
    }));
  });
}

export const readPermissionTable = (): PermissionTable => ({ items: permissions.map((permission) => ({ permission, workspaces: [...holdersOf(permission)] })) });

const findSettings = async (transaction: Parameters<Parameters<typeof asSignedIn>[1]>[0]): Promise<SiteSettings> => {
  // The dates come as text, and the names inside `maintenance` stay as they are.
  const { rows } = await sql<Omit<SiteSettings, "maintenance"> & { maintenance: string }>`
    select version, support_from, support_to, holidays::text[] as holidays, community_open, game_open, maintenance::text as maintenance from app.managed_settings
  `.execute(transaction);
  return { ...rows[0]!, maintenance: JSON.parse(rows[0]!.maintenance) as SiteSettings["maintenance"] };
};

export const readSettings = (session: Session): Promise<SiteSettings> => asSignedIn(session, findSettings);

export async function saveSettings(session: Session, body: SiteSettings): Promise<SiteSettings> {
  const { supportFrom, supportTo, maintenance: { state, startsAt, endsAt, message } } = body;
  const wrong = [
    supportFrom >= supportTo && "supportTo",
    state === "announced" && startsAt === null && "maintenance.startsAt",
    startsAt !== null && endsAt !== null && Date.parse(endsAt) <= Date.parse(startsAt) && "maintenance.endsAt",
    ...(["en", "zh-HK"] as const).map((locale) => state !== "off" && message[locale] === "" && `maintenance.message.${locale}`),
  ].filter((path) => path !== false);
  if (wrong.length > 0) throw new ApiError("VALIDATION_FAILED", { fields: wrong.map((path) => ({ path, code: path.endsWith("startsAt") || path.includes("message") ? "REQUIRED" : "INVALID_FORMAT" })) });
  return asSignedIn(session, async (transaction) => {
    await sql`select app.save_settings(${body.version}, ${JSON.stringify(body)}::jsonb, ${hasProof(session)}, ${requestId()})`.execute(transaction);
    return findSettings(transaction);
  });
}
