import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  accessChangeRequestSchema, accessChangeResponseSchema, AccessPreview, accessPreviewRequestSchema, Enrolment, enrolmentsQuerySchema, enrolmentsResponseSchema, Learner, learnerActionRequestSchema,
  learnerNoteRequestSchema, learnersQuerySchema, learnersResponseSchema, LearnerSummary,
} from "../../contracts/operations";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { once } from "../publishing/once";

/** Students as staff see them, and changes of access without an order. The database decides who sees whom, and records every look. */

type Database = Transaction<PersonTables>;

// ---- Finding ----

type SummaryRow = LearnerSummary & { readonly createdAt: Date };
const toSummary = ({ id, name, email, state, joinedOn, courses }: LearnerSummary): LearnerSummary => ({ id, name, email, state, joinedOn, courses });

const recordLook = (transaction: Database, action: "search" | "open" | "enrolments", personId: string | null, found: number | null) =>
  sql`select app.record_look(${action}, ${personId}, ${found}, ${requestId()})`.execute(transaction);

/** The newest first. An order number has to be whole. */
export function listLearners(session: Session, { q, courseId, state, cursor, limit }: z.infer<typeof learnersQuerySchema>): Promise<z.infer<typeof learnersResponseSchema>> {
  const cursors = pageCursors("learners", q, courseId, state);
  const after = cursors.read(cursor);
  const number = (q ?? "").trim().toUpperCase();
  const words = (q ?? "").split(/\s+/u).filter(Boolean);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SummaryRow>`
      select id, name, email, state, joined_on, courses, created_at from app.managed_learners
      where ${q ? sql`(not exists (select from unnest(${words}::text[]) word where position(app.folded(word) in words) = 0)
          or id in (select app.learners_of_order(${number})))` : sql`true`}
        and ${courseId ? sql`id in (select person_id from app.managed_enrolments where course_id = ${courseId} and state <> 'ended')` : sql`true`}
        and ${state ? sql`state = ${state}` : sql`true`} and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    const page = cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toSummary);
    await recordLook(transaction, "search", null, page.items.length);
    return page;
  });
}

interface AccessRow extends Omit<Enrolment, "learner" | "course" | "startsAt" | "endsAt"> {
  readonly personId: string;
  readonly courseId: string;
  readonly title: Enrolment["course"]["title"];
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly createdAt: Date;
}
const toAccess = ({ id, version, courseId, title, state, startsAt, endsAt, source, order, canChange }: AccessRow) => ({
  id, version, course: { id: courseId, title }, state, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), source, order, canChange,
});

async function findLearner(transaction: Database, id: string): Promise<Learner> {
  const { rows } = await sql<SummaryRow & { version: number; notes: Learner["notes"]; devices: number; openTickets: number; sameAs: string[]; actions: Learner["actions"] }>`
    select learners.*, details.* from app.managed_learners learners cross join lateral app.learner_details(learners.id) details where learners.id = ${id}
  `.execute(transaction);
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  const { rows: access } = await sql<AccessRow>`select * from app.managed_enrolments where person_id = ${id} order by ends_at desc, id limit 200`.execute(transaction);
  const { rows: same } = await sql<SummaryRow>`select * from app.managed_learners where id = any (${row.sameAs}::uuid[]) order by created_at, id`.execute(transaction);
  return { ...toSummary(row), version: row.version, access: access.map(toAccess), notes: row.notes, devices: row.devices, openTickets: row.openTickets, mayBeSameAs: same.map(toSummary), actions: row.actions };
}

export const readLearner = (session: Session, id: string): Promise<Learner> =>
  asSignedIn(session, async (transaction) => {
    const learner = await findLearner(transaction, id);
    await recordLook(transaction, "open", id, null);
    return learner;
  });

export const addLearnerNote = (session: Session, id: string, { text }: z.infer<typeof learnerNoteRequestSchema>, key: string): Promise<Learner> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "learners.note", key, body: [id, text] }, async () => {
      const { rows } = await sql<{ id: string }>`select app.add_learner_note(${id}, ${text}, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findLearner(transaction, id);
  });

export const actOnLearner = (session: Session, id: string, { action, version, reason }: z.infer<typeof learnerActionRequestSchema>, key: string): Promise<Learner> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "learners.act", key, body: [id, action, version, reason] }, async () => {
      await sql`select app.act_on_learner(${id}, ${action}, ${version}, ${reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findLearner(transaction, id);
  });

export function listEnrolments(session: Session, { courseId, state, source, endsBefore, cursor, limit }: z.infer<typeof enrolmentsQuerySchema>): Promise<z.infer<typeof enrolmentsResponseSchema>> {
  const cursors = pageCursors("enrolments", courseId, state, source, endsBefore);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    // First which ones, then the rest of only those. The titles of everybody's courses take a second.
    const { rows: found } = await sql<{ id: string }>`
      select id from app.managed_enrolments enrolments
      where ${courseId ? sql`enrolments.course_id = ${courseId}` : sql`true`} and ${state ? sql`enrolments.state = ${state}` : sql`true`} and ${source ? sql`enrolments.source = ${source}` : sql`true`}
        and ${endsBefore ? sql`enrolments.ends_at < ${endsBefore}::date::timestamp at time zone 'Asia/Hong_Kong'` : sql`true`}
        and ${after ? sql`(enrolments.created_at, enrolments.id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by enrolments.created_at desc, enrolments.id desc limit ${limit + 1}
    `.execute(transaction);
    const { rows } = await sql<AccessRow & { name: string | null; email: string }>`
      select enrolments.*, learners.name, learners.email from app.managed_enrolments enrolments join app.managed_learners learners on learners.id = enrolments.person_id
      where enrolments.id = any (${found.map(({ id }) => id)}::uuid[]) order by enrolments.created_at desc, enrolments.id desc
    `.execute(transaction);
    const page = cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), (row) => ({ ...toAccess(row), learner: { id: row.personId, name: row.name, email: row.email } }));
    await recordLook(transaction, "enrolments", null, page.items.length);
    return page;
  });
}

// ---- Changing access ----

export const previewAccess = (session: Session, { learnerIds, change }: z.infer<typeof accessPreviewRequestSchema>): Promise<AccessPreview> =>
  asSignedIn(session, async (transaction) => {
    const { rows: made } = await sql<{ id: string }>`select app.preview_access(${learnerIds}::uuid[], ${JSON.stringify(change)}::jsonb) as id`.execute(transaction);
    const { rows } = await sql<AccessPreview>`select id, expires_at, change, course_title, will_change, skipped from app.my_access_previews where id = ${made[0]!.id}`.execute(transaction);
    return rows[0]!;
  });

/** The same preview changes everyone once, however often it is sent. */
export const changeAccess = (session: Session, { previewId, reason }: z.infer<typeof accessChangeRequestSchema>): Promise<z.infer<typeof accessChangeResponseSchema>> =>
  asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ changed: number }>`select app.change_access(${previewId}, ${reason}, ${hasProof(session)}, ${requestId()}) as changed`.execute(transaction);
    return { changed: rows[0]!.changed };
  });
