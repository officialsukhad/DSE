import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type {
  dataRequestActionSchema, DataRequest, dataRequestsResponseSchema, ManagedDataRequest, managedDataRequestsQuerySchema, managedDataRequestsResponseSchema, openDataRequestSchema,
  RetentionItem, retentionDecisionRequestSchema, retentionQuerySchema, retentionResponseSchema,
} from "../../contracts/requests";
import type { Locale } from "../../i18n/locales";
import { jobsDatabase } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import { disposition } from "../files/files";
import { fileStorage, readAll, type Place } from "../files/storage";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { countEmail } from "../limits/emails";
import { sendMessage } from "../messages/messages";
import { once } from "../publishing/once";
import { traced } from "../tracing";

/** Requests of people about their own data, the work of staff on them, and the yearly list. The database holds the rules. */

type Database = Parameters<Parameters<typeof asSignedIn>[1]>[0];
type Dates = "createdAt" | "copy";
type RowDates = { readonly createdAt: Date; readonly copyReadyAt: Date | null; readonly copyEndsAt: Date | null };
type Row = Omit<DataRequest, Dates> & RowDates;
type ManagedRow = Omit<ManagedDataRequest, Dates | "person" | "blockedBy"> & { readonly blockedBy: ManagedDataRequest["blockedBy"] | null } & RowDates & { readonly personId: string; readonly personName: string | null; readonly personEmail: string | null };
interface Told {
  readonly to: string;
  readonly language: Locale;
}

const place = (id: string): Place => `copies/${id}`;
const toCopy = ({ copyReadyAt, copyEndsAt }: RowDates): DataRequest["copy"] => (copyReadyAt && copyEndsAt ? { readyAt: copyReadyAt.toISOString(), endsAt: copyEndsAt.toISOString() } : null);
const toRequest = (row: Row): DataRequest => ({
  id: row.id,
  number: row.number,
  kind: row.kind,
  state: row.state,
  message: row.message,
  createdAt: row.createdAt.toISOString(),
  answerBy: row.answerBy,
  answer: row.answer,
  copy: toCopy(row),
  canWithdraw: row.canWithdraw,
});
const toManaged = (row: ManagedRow): ManagedDataRequest => ({
  id: row.id,
  number: row.number,
  kind: row.kind,
  state: row.state,
  message: row.message,
  createdAt: row.createdAt.toISOString(),
  answerBy: row.answerBy,
  answer: row.answer,
  copy: toCopy(row),
  version: row.version,
  person: { id: row.personId, name: row.personName, email: row.personEmail },
  assignee: row.assignee,
  groups: row.groups,
  actions: row.actions,
  givesUpAccess: row.givesUpAccess,
  ...(row.blockedBy && { blockedBy: row.blockedBy }),
});

// ---- One's own ----

async function findOwn(transaction: Database, id: string): Promise<DataRequest> {
  const { rows } = await sql<Row>`select * from app.my_data_requests where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toRequest(rows[0]);
}

export function listDataRequests(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof dataRequestsResponseSchema>> {
  const cursors = pageCursors("dataRequests");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.my_data_requests where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toRequest);
  });
}

export const openDataRequest = (session: Session, body: z.infer<typeof openDataRequestSchema>, key: string): Promise<DataRequest> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "dataRequests.open", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.open_data_request(${body.kind}, ${body.message}, ${hasProof(session)}, ${body.givesUpAccess ?? false}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findOwn(transaction, id);
  });

export const withdrawDataRequest = (session: Session, id: string): Promise<DataRequest> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.withdraw_data_request(${id})`.execute(transaction);
    return findOwn(transaction, id);
  });

/** The file itself. Only for the person whom it is about, right after the password. */
export async function openCopy(session: Session, id: string): Promise<{ readonly name: string; readonly bytes: Buffer }> {
  const number = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ number: string }>`select app.open_copy(${id}, ${hasProof(session)}, ${requestId()}) as number`.execute(transaction);
    return rows[0]!.number;
  });
  const storage = fileStorage();
  if (!storage) throw new ApiError("PROVIDER_UNAVAILABLE");
  return { name: `${number}.json`, bytes: await traced("files.readCopy", async () => readAll(await storage.read(place(id)))) };
}

export const copyHeaders = (name: string) => ({
  "Content-Type": "application/json; charset=utf-8",
  "Content-Disposition": disposition(true, name),
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
});

// ---- Staff ----

async function findManaged(transaction: Database, id: string): Promise<ManagedDataRequest> {
  const { rows } = await sql<ManagedRow>`select * from app.show_data_requests(${id})`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toManaged(rows[0]);
}
export const readDataRequest = (session: Session, id: string): Promise<ManagedDataRequest> => asSignedIn(session, (transaction) => findManaged(transaction, id));

export function listManagedDataRequests(session: Session, { state, kind, cursor, limit }: z.infer<typeof managedDataRequestsQuerySchema>): Promise<z.infer<typeof managedDataRequestsResponseSchema>> {
  const cursors = pageCursors("managedDataRequests", state, kind);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<ManagedRow>`
      select * from app.show_data_requests(null) where ${state ? sql`state = ${state}` : sql`true`} and ${kind ? sql`kind = ${kind}` : sql`true`}
        and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toManaged);
  });
}

/** The address was read before it was deleted. If this email fails, nobody can send it again, because nothing keeps the address. */
function tellFormerOwner({ to, language }: Told): void {
  afterReply("personalData.messageFailed", () => countEmail("other", () => sendMessage({ to, language, kind: "accountDeleted" })));
}

export async function actOnDataRequest(session: Session, id: string, body: z.infer<typeof dataRequestActionSchema>, key: string): Promise<ManagedDataRequest> {
  const { action, version, answer, confirm } = body;
  if (action === "makeCopy" && !fileStorage()) throw new ApiError("FEATURE_UNAVAILABLE");
  let told: Told | null = null;
  const request = await asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "dataRequests.act", key, body: { id, ...body } }, async () => {
      const { rows } = await sql<{ told: Told | null }>`select app.act_on_data_request(${id}, ${action}, ${version}, ${answer}, ${confirm}, ${hasProof(session)}, ${requestId()}) as told`.execute(transaction);
      told = rows[0]!.told;
      return id;
    });
    return findManaged(transaction, id);
  });
  if (told) tellFormerOwner(told);
  if (action !== "take") afterReply("jobs.failed", wakeJobs);
  return request;
}

/** For the jobs. The bytes are saved outside a transaction, and a copy that was withdrawn meanwhile is removed again. */
export async function makeCopies(): Promise<void> {
  const storage = fileStorage();
  if (!storage) return;
  const database = jobsDatabase();
  const ended = await sql<{ id: string }>`select id from app.ended_copies()`.execute(database);
  for (const { id } of ended.rows) {
    await storage.remove(place(id));
    await sql`select app.copy_was_removed(${id})`.execute(database);
  }
  for (;;) {
    const { rows } = await sql<{ id: string; content: string }>`select id, content from app.take_copy()`.execute(database);
    if (!rows[0]) return;
    const { id, content } = rows[0];
    await traced("files.writeCopy", () => storage.write(place(id), new TextEncoder().encode(content), "application/json"));
    const ready = await sql<{ isReady: boolean }>`select app.copy_is_ready(${id}) as is_ready`.execute(database);
    if (!ready.rows[0]?.isReady) await storage.remove(place(id));
  }
}

// ---- The yearly list ----

export function listRetention(session: Session, { kind, cursor, limit }: z.infer<typeof retentionQuerySchema>): Promise<z.infer<typeof retentionResponseSchema>> {
  const cursors = pageCursors("retention", kind);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Omit<RetentionItem, "lastUsedOn"> & { lastUsedAt: Date; lastUsedOn: string }>`
      select *, app.day_in_hong_kong(last_used_at)::text as last_used_on from app.retention_items(${kind ?? null}, null)
      where ${after ? sql`(last_used_at, id) > (${new Date(after.value)}, ${after.id})` : sql`true`} order by last_used_at, id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ lastUsedAt, id }) => ({ value: lastUsedAt.getTime(), id }), ({ id, kind: what, label, lastUsedOn, records }) => ({ id, kind: what, label, lastUsedOn, records }));
  });
}

export async function decideRetention(session: Session, id: string, body: z.infer<typeof retentionDecisionRequestSchema>, key: string): Promise<void> {
  let told: Told | null = null;
  await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "retention.decide", key, body: { id, ...body } }, async () => {
      const { rows } = await sql<{ told: Told | null }>`select app.decide_retention(${id}, ${body.decision}, ${body.reason}, ${hasProof(session)}, ${requestId()}) as told`.execute(transaction);
      told = rows[0]!.told;
      return id;
    }),
  );
  if (told) tellFormerOwner(told);
  if (body.decision === "delete") afterReply("jobs.failed", wakeJobs);
}
