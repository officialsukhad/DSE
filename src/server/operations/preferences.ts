import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { emailDeliveriesQuerySchema, emailDeliveriesResponseSchema, NotificationPreferences, Preferences, saveNotificationPreferencesRequestSchema } from "../../contracts/requests";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";

/** What a person chose about their account and about what they are told, and what became of the emails. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];

const atTheStart: Preferences = {
  version: 0,
  avatar: "none",
  academic: { examYear: null, form: null, subjects: [] },
  display: { motion: "system", text: "normal", contrast: "system" },
};

async function findPreferences(transaction: Database): Promise<Preferences> {
  type Row = Pick<Preferences, "version" | "avatar" | "display"> & Preferences["academic"];
  const { rows } = await sql<Row>`select * from app.my_preferences`.execute(transaction);
  if (!rows[0]) return atTheStart;
  const { version, avatar, examYear, form, subjects, display } = rows[0];
  return { version, avatar, academic: { examYear, form, subjects }, display };
}

export const readPreferences = (session: Session): Promise<Preferences> => asSignedIn(session, findPreferences);

export const savePreferences = (session: Session, { version, ...content }: Preferences): Promise<Preferences> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_preferences(${version}, ${JSON.stringify(content)}::jsonb)`.execute(transaction);
    return findPreferences(transaction);
  });

async function findNoticePreferences(transaction: Database): Promise<NotificationPreferences> {
  const { rows } = await sql<{ version: number; groups: NotificationPreferences["groups"]; quietFrom: string | null; quietTo: string | null }>`
    select * from app.my_notice_preferences
  `.execute(transaction);
  const { version, groups, quietFrom, quietTo } = rows[0]!;
  return { version, groups, quiet: quietFrom && quietTo ? { from: quietFrom, to: quietTo } : null };
}

export const readNoticePreferences = (session: Session): Promise<NotificationPreferences> => asSignedIn(session, findNoticePreferences);

const canEmail = new Set<string>(["community", "announcements", "reminders"]);

export function saveNoticePreferences(session: Session, { version, groups, quiet }: z.infer<typeof saveNotificationPreferencesRequestSchema>): Promise<NotificationPreferences> {
  const fields = groups.flatMap(({ group, byEmail }, place) => (byEmail && !canEmail.has(group) ? [{ path: `groups.${place}.byEmail`, code: "INVALID_FORMAT" as const }] : []));
  if (quiet && quiet.from === quiet.to) fields.push({ path: "quiet.to", code: "INVALID_FORMAT" });
  if (fields.length > 0) throw new ApiError("VALIDATION_FAILED", { fields });
  const chosen = Object.fromEntries(groups.map(({ group, onSite, byEmail }) => [group, { onSite, byEmail }]));
  return asSignedIn(session, async (transaction) => {
    await sql`select app.save_notice_preferences(${version}, ${JSON.stringify(chosen)}::jsonb, ${quiet?.from ?? null}, ${quiet?.to ?? null})`.execute(transaction);
    return findNoticePreferences(transaction);
  });
}

export function listEmailDeliveries(session: Session, { state, cursor, limit }: z.infer<typeof emailDeliveriesQuerySchema>): Promise<z.infer<typeof emailDeliveriesResponseSchema>> {
  const cursors = pageCursors("emailDeliveries", state);
  const after = cursors.read(cursor);
  type Item = z.infer<typeof emailDeliveriesResponseSchema>["items"][number];
  type Row = Omit<Item, "createdAt" | "sentAt"> & { readonly createdAt: Date; readonly sentAt: Date | null };
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.email_deliveries where ${state ? sql`state = ${state}` : sql`true`} and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), ({ createdAt, sentAt, ...row }) => ({ ...row, createdAt: createdAt.toISOString(), sentAt: sentAt?.toISOString() ?? null }));
  });
}
