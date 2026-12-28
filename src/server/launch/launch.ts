import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type {
  addIssueRequestSchema, agreeRequestSchema, goOnRequestSchema, Launch, LaunchCheck, launchChecksResponseSchema, LaunchIssue, launchIssuesQuerySchema, launchIssuesResponseSchema, pauseLaunchRequestSchema, PilotLearner, pilotLearnersResponseSchema,
  Release, ReleaseRecord, releasesResponseSchema, reviewReleaseRequestSchema, saveCheckRequestSchema, saveIssueRequestSchema, saveScopeRequestSchema,
} from "../../contracts/launch";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { once } from "../publishing/once";
import { isLaunchEnforced } from "./gate";

/** The pilot and the launch, for a Super admin. The rules are in the database, in `launch.sql`. */

type Database = Transaction<PersonTables>;
type PageQuery = z.infer<typeof pageQuerySchema>;

// ---- The stage ----

const findLaunch = async (transaction: Database): Promise<Launch> => (await sql<{ launch: Launch }>`select app.show_launch(${isLaunchEnforced()}) as launch`.execute(transaction)).rows[0]!.launch;
export const readLaunch = (session: Session): Promise<Launch> => asSignedIn(session, findLaunch);

export const saveScope = (session: Session, { version, courseId, maximumLearners, from, to, purpose }: z.infer<typeof saveScopeRequestSchema>): Promise<Launch> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_scope(${version}, ${courseId}, ${maximumLearners}, ${from}::date, ${to}::date, ${purpose}, ${requestId()})`.execute(transaction);
    return findLaunch(transaction);
  });

/** Once for each key, and the answer is the launch as it is now. */
function change(session: Session, kind: string, body: object, key: string, work: (transaction: Database) => Promise<unknown>): Promise<Launch> {
  return asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind, key, body }, async () => {
      await work(transaction);
      return session.personId;
    });
    return findLaunch(transaction);
  });
}
export const agree = (session: Session, body: z.infer<typeof agreeRequestSchema>, key: string): Promise<Launch> =>
  change(session, "launch.agree", body, key, (transaction) =>
    sql`select app.agree_to_stage(${body.version}, ${body.stage}, ${body.role}, ${body.name}, ${body.evidence}, ${hasProof(session)}, ${requestId()})`.execute(transaction));
export const goOn = (session: Session, body: z.infer<typeof goOnRequestSchema>, key: string): Promise<Launch> =>
  change(session, "launch.goOn", body, key, (transaction) => sql`select app.go_to_stage(${body.version}, ${body.stage}, ${body.reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction));
export const pause = (session: Session, body: z.infer<typeof pauseLaunchRequestSchema>, key: string): Promise<Launch> =>
  change(session, "launch.pause", body, key, (transaction) => sql`select app.pause_launch(${body.version}, ${body.isPaused}, ${body.reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction));

// ---- Checks ----

export const listChecks = (session: Session): Promise<z.infer<typeof launchChecksResponseSchema>> =>
  asSignedIn(session, async (transaction) => ({ items: (await sql<{ items: LaunchCheck[] }>`select app.list_launch_checks() as items`.execute(transaction)).rows[0]!.items }));

export const saveCheck = (session: Session, key: string, { version, state, evidence }: z.infer<typeof saveCheckRequestSchema>): Promise<LaunchCheck> =>
  asSignedIn(session, async (transaction) => (await sql<{ item: LaunchCheck }>`select app.save_launch_check(${key}, ${version}, ${state}, ${evidence}, ${requestId()}) as item`.execute(transaction)).rows[0]!.item);

// ---- Faults ----

type IssueRow = Omit<LaunchIssue, "check" | "createdAt" | "updatedAt"> & { readonly checkKey: LaunchIssue["check"]; readonly createdAt: Date; readonly updatedAt: Date };
const toIssue = ({ checkKey, createdAt, updatedAt, ...row }: IssueRow): LaunchIssue => ({ ...row, check: checkKey, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() });
const findIssue = async (transaction: Database, id: string) => toIssue((await sql<IssueRow>`select * from app.managed_issues where id = ${id}`.execute(transaction)).rows[0]!);

/** Newest first. */
export function listIssues(session: Session, { cursor, limit, state, severity }: z.infer<typeof launchIssuesQuerySchema>): Promise<z.infer<typeof launchIssuesResponseSchema>> {
  const cursors = pageCursors("launchIssues", state, severity);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<IssueRow>`
      select * from app.managed_issues where ${state ? sql`state = ${state}` : sql`true`} and ${severity ? sql`severity = ${severity}` : sql`true`} and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toIssue);
  });
}
export const addIssue = (session: Session, body: z.infer<typeof addIssueRequestSchema>, key: string): Promise<LaunchIssue> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "launchIssues.add", key, body }, async () =>
      (await sql<{ id: string }>`select app.add_issue(${JSON.stringify(body)}::jsonb, ${requestId()}) as id`.execute(transaction)).rows[0]!.id);
    return findIssue(transaction, id);
  });
export const saveIssue = (session: Session, id: string, { version, severity, state, note }: z.infer<typeof saveIssueRequestSchema>): Promise<LaunchIssue> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_issue(${id}, ${version}, ${severity}, ${state}, ${note}, ${requestId()})`.execute(transaction);
    return findIssue(transaction, id);
  });

// ---- Who tries it ----

type LearnerRow = Omit<PilotLearner, "addedAt"> & { readonly addedAt: Date };
const toLearner = ({ addedAt, ...row }: LearnerRow): PilotLearner => ({ ...row, addedAt: addedAt.toISOString() });

/** Newest first. */
export function listLearners(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof pilotLearnersResponseSchema>> {
  const cursors = pageCursors("pilotLearners");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<LearnerRow>`select * from app.list_pilot_learners(${after ? new Date(after.value) : null}, ${after?.id ?? null}, ${limit + 1}, null)`.execute(transaction);
    return cursors.page(rows, limit, ({ addedAt, id }) => ({ value: addedAt.getTime(), id }), toLearner);
  });
}
export const addLearner = (session: Session, id: string): Promise<PilotLearner> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.set_pilot_learner(${id}, true, ${requestId()})`.execute(transaction);
    return toLearner((await sql<LearnerRow>`select * from app.list_pilot_learners(null, null, 1, ${id})`.execute(transaction)).rows[0]!);
  });
export async function removeLearner(session: Session, id: string): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.set_pilot_learner(${id}, false, ${requestId()})`.execute(transaction));
}

// ---- What is live ----

/** Newest first. */
export function listReleases(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof releasesResponseSchema>> {
  const cursors = pageCursors("releases");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ id: string; deployedAt: Date; release: Release }>`select * from app.list_releases(${after ? new Date(after.value) : null}, ${after?.id ?? null}, ${limit + 1})`.execute(transaction);
    return cursors.page(rows, limit, ({ deployedAt, id }) => ({ value: deployedAt.getTime(), id }), ({ release }) => release);
  });
}
const findRecord = async (transaction: Database, id: string): Promise<ReleaseRecord> => {
  const { record } = (await sql<{ record: ReleaseRecord | null }>`select app.show_record(${id}) as record`.execute(transaction)).rows[0]!;
  if (!record) throw new ApiError("NOT_FOUND");
  return record;
};
export const readRelease = (session: Session, id: string): Promise<ReleaseRecord> => asSignedIn(session, (transaction) => findRecord(transaction, id));

export const reviewRelease = (session: Session, id: string, body: z.infer<typeof reviewReleaseRequestSchema>, key: string): Promise<Release> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "releases.review", key, body: { id, ...body } }, async () => {
      await sql`select app.review_release(${id}, ${body.version}, ${body.point}, ${body.isFine}, ${body.note}, ${requestId()})`.execute(transaction);
      return id;
    });
    return (await findRecord(transaction, id)).release;
  });
