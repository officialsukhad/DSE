import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  casesQuerySchema, createBoardRequestSchema, ManagedBoard, managedBoardsResponseSchema, ModerationCase, moderationActionRequestSchema, ModerationCaseSummary, moderationCasesResponseSchema,
  revealAuthorResponseSchema, saveBoardRequestSchema,
} from "../../contracts/community";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { displayName } from "../identity/details";
import { hasProof, holds, type Session } from "../identity/session";
import { once } from "../publishing/once";

/** What moderators see and decide. Whose account a post is from is never in it, except in `revealAuthor`. */

type Row = Omit<ModerationCaseSummary, "createdAt" | "excerpt"> & {
  readonly version: number;
  readonly createdAt: Date;
  readonly body: string | null;
  readonly postId: string;
  readonly threadId: string;
  readonly postAt: Date;
  readonly postState: ModerationCase["post"]["state"];
  readonly authorName: string;
  readonly authorState: ModerationCase["author"]["state"];
  readonly earlierDecisions: number;
  readonly appeal: string | null;
};
const toSummary = ({ id, kind, state, createdAt, boardTitle, threadTitle, body, reasons, reports }: Row): ModerationCaseSummary => ({
  id, kind, state, createdAt: createdAt.toISOString(), boardTitle, threadTitle, excerpt: [...(body ?? "")].slice(0, 150).join(""), reasons, reports,
});

/** The one that has waited longest comes first, and `unsafe` before all others. */
export function listCases(session: Session, { state, kind, boardId, cursor, limit }: z.infer<typeof casesQuerySchema>): Promise<z.infer<typeof moderationCasesResponseSchema>> {
  const cursors = pageCursors("moderationCases", state, kind, boardId);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row & { place: string }>`
      select * from (
        select *, (extract(epoch from created_at) * 1000)::bigint + case when is_unsafe then 0 else 1000000000000000 end as place from app.managed_moderation_cases
        where state = ${state} and ${kind === undefined ? sql`true` : sql`kind = ${kind}`} and ${boardId === undefined ? sql`true` : sql`board_id = ${boardId}`}
      ) cases
      where ${after ? sql`(place, id) > (${after.value}, ${after.id})` : sql`true`} order by place, id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, id }) => ({ value: Number(place), id }), toSummary);
  });
}

async function findCase(transaction: Transaction<PersonTables>, id: string): Promise<ModerationCase> {
  const { rows } = await sql<Row & { details: Pick<ModerationCase, "notes" | "history"> & Pick<ModerationCase["post"], "before">; actions: ModerationCase["actions"] }>`
    select *, app.case_details(id) as details, app.case_actions(id) as actions from app.managed_moderation_cases where id = ${id}
  `.execute(transaction);
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  return {
    ...toSummary(row), version: row.version,
    post: { id: row.postId, threadId: row.threadId, body: row.body ?? "", at: row.postAt.toISOString(), state: row.postState, before: row.details.before },
    author: { name: row.authorName, state: row.authorState, earlierDecisions: row.earlierDecisions },
    notes: row.details.notes, appeal: row.appeal, history: row.details.history, actions: row.actions,
  };
}
export const readCase = (session: Session, id: string): Promise<ModerationCase> => asSignedIn(session, (transaction) => findCase(transaction, id));

export const actOnCase = (session: Session, id: string, body: z.infer<typeof moderationActionRequestSchema>, key: string): Promise<ModerationCase> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "moderationCases.act", key, body: [id, body] }, async () => {
      const { version, action, reason, note, days } = body;
      await sql`select app.moderate(${id}, ${version}, ${action}, ${reason}, ${note}, ${days}, ${requestId()})`.execute(transaction);
      return id;
    });
    return findCase(transaction, id);
  });

/** For when someone is in danger, or the police ask. Each look is recorded, also a repeated one. */
export function revealAuthor(session: Session, id: string, reason: string): Promise<z.infer<typeof revealAuthorResponseSchema>> {
  if (!holds(session, "community.manage")) throw new ApiError("FORBIDDEN");
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ learnerId: string; firstName: string | null; lastName: string | null; nameOrder: "firstNameFirst" | "lastNameFirst" }>`
      select * from app.reveal_author(${id}, ${reason}, ${hasProof(session)}, ${requestId()})
    `.execute(transaction);
    const { learnerId, firstName, lastName, nameOrder } = rows[0]!;
    return { learnerId, name: firstName === null ? null : displayName({ firstName, lastName }, nameOrder) };
  });
}

// ---- Boards ----

type BoardRow = ManagedBoard & { readonly createdAt: Date };
const toBoard = ({ id, version, kind, title, description, subject, slowModeSeconds, isHeldFirst, isOpen, members }: BoardRow): ManagedBoard => ({
  id, version, kind, title, description, subject, slowModeSeconds, isHeldFirst, isOpen, members,
});

export function listManagedBoards(session: Session, { cursor, limit }: { cursor?: string | undefined; limit: number }): Promise<z.infer<typeof managedBoardsResponseSchema>> {
  const cursors = pageCursors("managedBoards");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<BoardRow>`
      select * from app.managed_boards where title is not null and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toBoard);
  });
}

async function findBoard(transaction: Transaction<PersonTables>, id: string): Promise<ManagedBoard> {
  const { rows } = await sql<BoardRow>`select * from app.managed_boards where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toBoard(rows[0]);
}

export const createBoard = (session: Session, board: z.infer<typeof createBoardRequestSchema>, key: string): Promise<ManagedBoard> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "boards.create", key, body: board }, async () => {
      const { rows } = await sql<{ id: string }>`select app.save_board(null, null, ${JSON.stringify(board)}::jsonb, true, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findBoard(transaction, id);
  });

/** A course board keeps the name of its course, whatever is sent. */
export const saveBoard = (session: Session, id: string, { version, ...board }: z.infer<typeof saveBoardRequestSchema>): Promise<ManagedBoard> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_board(${id}, ${version}, ${JSON.stringify(board)}::jsonb, ${hasProof(session)}, ${requestId()})`.execute(transaction);
    return findBoard(transaction, id);
  });
