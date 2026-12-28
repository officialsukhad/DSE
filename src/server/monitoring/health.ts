import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import {
  measureKeys, type addDrillRequestSchema, type Alert, type alertActionRequestSchema, type AlertRecipients, type alertRecipientsRequestSchema, type alertsQuerySchema, type alertsResponseSchema, type Drill, type drillsResponseSchema, type limitRequestSchema,
  type Measure, type MeasureKey, type SiteHealth,
} from "../../contracts/monitoring";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";
import { afterReply } from "../http/after-reply";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { once } from "../publishing/once";
import { addFigures } from "./figures";

/** What a Super admin sees of the site's health, and does about it. The rules are in the database, in `site_health.sql`. */

type Database = Transaction<PersonTables>;
const iso = (time: Date | null) => time?.toISOString() ?? null;

// ---- Figures ----

/** The database gives large counts as text. */
interface MeasureRow {
  readonly key: MeasureKey;
  readonly version: number;
  readonly value: string | null;
  readonly limitValue: number;
  readonly highest: string | null;
  readonly measuredAt: Date | null;
}
function toMeasure({ key, version, value: found, limitValue: limit, highest, measuredAt }: MeasureRow): Measure {
  const value = found === null ? null : Number(found);
  return { key, version, value, limit, state: value === null ? "unknown" : value >= limit ? "over" : "good", highest: highest === null ? null : Number(highest), measuredAt: iso(measuredAt) };
}

/** Whoever opens the page sees figures of this minute, whatever the visitors did. */
export async function readHealth(session: Session): Promise<SiteHealth> {
  await addFigures();
  const { rows } = await asSignedIn(session, (transaction) => sql<MeasureRow>`select * from app.managed_measures order by place`.execute(transaction));
  return { at: new Date().toISOString(), release: readEnv(process.env).RELEASE_SHA ?? null, measures: rows.map(toMeasure) };
}

export const saveLimit = (session: Session, name: string, { version, limit, reason }: z.infer<typeof limitRequestSchema>): Promise<Measure> =>
  asSignedIn(session, async (transaction) => {
    const key = measureKeys.find((known) => known === name);
    if (!key) throw new ApiError("NOT_FOUND");
    await sql`select app.set_measure_limit(${key}, ${version}, ${limit}, ${reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
    return toMeasure((await sql<MeasureRow>`select * from app.managed_measures where key = ${key}`.execute(transaction)).rows[0]!);
  });

// ---- Alerts ----

type AlertRow = Pick<Alert, "id" | "version" | "measure" | "isDrill" | "state" | "toldCount" | "seenBy" | "note"> & {
  readonly value: string | null;
  readonly limitValue: number;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly seenAt: Date | null;
};
const toAlert = ({ limitValue, value, startedAt, endedAt, seenAt, ...row }: AlertRow): Alert => ({
  ...row,
  value: value === null ? null : Number(value),
  limit: limitValue,
  startedAt: startedAt.toISOString(),
  endedAt: iso(endedAt),
  seenAt: iso(seenAt),
  actions: row.state === "open" ? ["see", "close"] : row.state === "seen" ? ["close"] : [],
});
const findAlert = async (transaction: Database, id: string) => toAlert((await sql<AlertRow>`select * from app.managed_alerts where id = ${id}`.execute(transaction)).rows[0]!);

/** Newest first. */
export function listAlerts(session: Session, { cursor, limit, state }: z.infer<typeof alertsQuerySchema>): Promise<z.infer<typeof alertsResponseSchema>> {
  const cursors = pageCursors("alerts", state);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<AlertRow>`
      select * from app.managed_alerts where ${state ? sql`state = ${state}` : sql`true`} and ${after ? sql`(started_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by started_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ startedAt, id }) => ({ value: startedAt.getTime(), id }), toAlert);
  });
}

export const actOnAlert = (session: Session, id: string, body: z.infer<typeof alertActionRequestSchema>, key: string): Promise<Alert> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "alerts.act", key, body: { id, ...body } }, async () => {
      await sql`select app.act_on_alert(${id}, ${body.action}, ${body.version}, ${body.action === "close" ? body.note : null}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findAlert(transaction, id);
  });

export async function rehearseAlert(session: Session, measure: MeasureKey, key: string): Promise<Alert> {
  const alert = await asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "alerts.rehearse", key, body: { measure } }, async () => {
      const { rows } = await sql<{ id: string }>`select app.rehearse_alert(${measure}, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findAlert(transaction, id);
  });
  afterReply("jobs.failed", wakeJobs);
  return alert;
}

async function findPeople(transaction: Database): Promise<AlertRecipients> {
  const { rows } = await sql<{ version: number; id: string; name: string; isTold: boolean }>`select * from app.show_alert_people()`.execute(transaction);
  return { version: rows[0]!.version, people: rows.map(({ id, name, isTold }) => ({ id, name, isTold })) };
}
export const readPeople = (session: Session): Promise<AlertRecipients> => asSignedIn(session, findPeople);

export const choosePeople = (session: Session, { version, toldIds, reason }: z.infer<typeof alertRecipientsRequestSchema>): Promise<AlertRecipients> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.choose_alert_people(${version}, ${toldIds}::uuid[], ${reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
    return findPeople(transaction);
  });

// ---- Rehearsals ----

type DrillRow = Omit<Drill, "createdAt"> & { readonly createdAt: Date };
export const toDrill = ({ createdAt, ...row }: DrillRow): Drill => ({ ...row, createdAt: createdAt.toISOString() });

/** Newest first. */
export function listDrills(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof drillsResponseSchema>> {
  const cursors = pageCursors("drills");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<DrillRow>`
      select * from app.managed_drills where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toDrill);
  });
}

export const addDrill = (session: Session, body: z.infer<typeof addDrillRequestSchema>, key: string): Promise<Drill> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "drills.add", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.add_drill(${JSON.stringify(body)}::jsonb, ${readEnv(process.env).RELEASE_SHA ?? null}, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return toDrill((await sql<DrillRow>`select * from app.managed_drills where id = ${id}`.execute(transaction)).rows[0]!);
  });
