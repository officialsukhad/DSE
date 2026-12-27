import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type {
  Announcement, announcementActionRequestSchema, createAnnouncementRequestSchema, ManagedAnnouncement, managedAnnouncementsQuerySchema, managedAnnouncementsResponseSchema, saveAnnouncementRequestSchema,
} from "../../contracts/campaigns";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { afterReply } from "../http/after-reply";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { mostFor } from "../limits/emails";
import { once } from "../publishing/once";

/** Announcements, which are notices on the site. The database decides who may write to whom, and tells everyone once. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];
type Row = Omit<ManagedAnnouncement, "sendAt" | "sentAt"> & { readonly sendAt: Date | null; readonly sentAt: Date | null; readonly createdAt: Date };

const columns = sql`id, version, title, words, audience, target, is_marketing, also_email, state, send_at, sent_at, created_at, reaches, read, by_name, actions`;
const toAnnouncement = (row: Row): ManagedAnnouncement => ({
  id: row.id,
  version: row.version,
  title: row.title,
  words: row.words,
  audience: row.audience,
  target: row.target,
  isMarketing: row.isMarketing,
  alsoEmail: row.alsoEmail,
  state: row.state,
  sendAt: row.sendAt?.toISOString() ?? null,
  sentAt: row.sentAt?.toISOString() ?? null,
  reaches: row.reaches,
  read: row.read,
  byName: row.byName,
  actions: row.actions,
});

async function findOne(transaction: Database, id: string): Promise<ManagedAnnouncement> {
  const { rows } = await sql<Row>`select ${columns} from app.managed_announcements where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toAnnouncement(rows[0]);
}

export function listAnnouncements(session: Session, { state, cursor, limit }: z.infer<typeof managedAnnouncementsQuerySchema>): Promise<z.infer<typeof managedAnnouncementsResponseSchema>> {
  const cursors = pageCursors("announcements", state);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select ${columns} from app.managed_announcements
      where ${state ? sql`state = ${state}` : sql`true`} and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toAnnouncement);
  });
}

export const createAnnouncement = (session: Session, body: z.infer<typeof createAnnouncementRequestSchema>, key: string): Promise<ManagedAnnouncement> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "announcements.create", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.create_announcement(${JSON.stringify(body)}::jsonb, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findOne(transaction, id);
  });

export const saveAnnouncement = (session: Session, id: string, { version, ...content }: z.infer<typeof saveAnnouncementRequestSchema>): Promise<ManagedAnnouncement> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_announcement(${id}, ${version}, ${JSON.stringify(content)}::jsonb, ${requestId()})`.execute(transaction);
    return findOne(transaction, id);
  });

export async function actOnAnnouncement(session: Session, id: string, body: z.infer<typeof announcementActionRequestSchema>, key: string): Promise<ManagedAnnouncement> {
  const { action, version, sendAt } = body;
  const announcement = await asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "announcements.act", key, body: [id, body] }, async () => {
      await sql`select app.act_on_announcement(${id}, ${action}, ${version}, ${sendAt}::timestamptz, ${mostFor("many")}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findOne(transaction, id);
  });
  if (action !== "withdraw") afterReply("jobs.failed", wakeJobs);
  return announcement;
}

export async function readAnnouncement(session: Session, id: string, locale: Locale): Promise<Announcement> {
  type Found = Pick<Announcement, "byName" | "at" | "target"> & { title: Record<Locale, string>; words: Record<Locale, string>; courseTitle: Record<Locale, string> | null };
  const { rows } = await asSignedIn(session, (transaction) => sql<{ found: string | null }>`select app.open_announcement(${id})::text as found`.execute(transaction));
  if (!rows[0]?.found) throw new ApiError("NOT_FOUND");
  const { title, words, courseTitle, byName, at, target } = JSON.parse(rows[0].found) as Found;
  return { id, title: title[locale], words: words[locale], byName, at, courseTitle: courseTitle?.[locale] ?? null, target };
}
