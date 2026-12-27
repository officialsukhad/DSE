import "server-only";
import { sql, type Transaction } from "kysely";
import { z } from "zod";
import type {
  acceptAnswerRequestSchema, Board, blocksResponseSchema, boardsResponseSchema, CommunityProfile, createReplyRequestSchema, createThreadRequestSchema, Decision, decisionsResponseSchema,
  editPostRequestSchema, Post, postHistoryResponseSchema, repliesResponseSchema, reportPostRequestSchema, saveProfileRequestSchema, Thread, threadMineRequestSchema, threadsQuerySchema,
  threadsResponseSchema, ThreadSummary,
} from "../../contracts/community";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { limitUses } from "../limits/attempts";
import { communityChanges } from "../limits/limits";
import { once } from "../publishing/once";
import { authorOf, markOf } from "./authors";
import { hasContactDetails, isGoodPseudonym } from "./words";

/** The database decides who may read and write what. Nothing of this is ever cached or logged. */

type Work<Result> = (transaction: Transaction<PersonTables>) => Promise<Result>;
interface PageQuery {
  readonly cursor?: string | undefined;
  readonly limit: number;
}
const inCommunity = <Result>(session: Session, work: Work<Result>): Promise<Result> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.enter_community()`.execute(transaction);
    return work(transaction);
  });
const changing = <Result>(session: Session, work: Work<Result>): Promise<Result> => limitUses(communityChanges(session.personId), () => inCommunity(session, work));

// ---- Who the person is here ----

async function findProfile(transaction: Transaction<PersonTables>): Promise<CommunityProfile> {
  const { rows } = await sql<Omit<CommunityProfile, "canRenameFrom" | "until"> & { canRenameFrom: Date | null; until: Date | null }>`
    select * from app.my_community_profile
  `.execute(transaction);
  const { canRenameFrom, until, pseudonym, guidelinesVersion, acceptedVersion, state } = rows[0]!;
  return {
    pseudonym, guidelinesVersion, acceptedVersion, state, until: until?.toISOString() ?? null,
    canRenameFrom: canRenameFrom && canRenameFrom > new Date() ? canRenameFrom.toISOString() : null,
  };
}
export const readProfile = (session: Session): Promise<CommunityProfile> => inCommunity(session, findProfile);

export function saveProfile(session: Session, { pseudonym, acceptedVersion }: z.infer<typeof saveProfileRequestSchema>): Promise<CommunityProfile> {
  if (!isGoodPseudonym(pseudonym)) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "pseudonym", code: "INVALID_FORMAT" }] });
  return changing(session, async (transaction) => {
    await sql`select app.save_community_profile(${pseudonym}, ${acceptedVersion})`.execute(transaction);
    return findProfile(transaction);
  });
}

// ---- Boards ----

type BoardRow = Board & { readonly isOpen: boolean };
const toBoard = ({ id, kind, title, description, subject, courseId, isMember, canPost, slowModeSeconds }: BoardRow): Board => ({
  id, kind, title, description, subject, courseId, isMember, canPost, slowModeSeconds,
});

export const listBoards = (session: Session): Promise<z.infer<typeof boardsResponseSchema>> =>
  inCommunity(session, async (transaction) => {
    const { rows } = await sql<BoardRow>`
      select * from app.my_board_list order by array_position(array['global', 'subject', 'group', 'course'], kind), title ->> 'en', id limit 300
    `.execute(transaction);
    return { items: rows.map(toBoard) };
  });

export async function saveMembership(session: Session, boardId: string, isMember: boolean): Promise<void> {
  await changing(session, (transaction) => sql`select app.save_membership(${boardId}, ${isMember})`.execute(transaction));
}

// ---- Threads ----

interface Author {
  readonly name: string;
  readonly role: "student" | "tutor";
}
type ThreadRow = Omit<ThreadSummary, "author" | "createdAt" | "lastPostAt" | "mine" | "isAnswered" | "excerpt" | "state"> & {
  readonly firstId: string;
  readonly body: string;
  readonly authorId: string;
  readonly by: Author;
  readonly state: Post["state"];
  readonly isMine: boolean;
  readonly isTeam: boolean;
  readonly version: number;
  readonly createdAt: Date;
  readonly lastPostAt: Date;
  readonly answerId: string | null;
  readonly isSaved: boolean;
  readonly isFollowed: boolean;
  readonly isMuted: boolean;
};
const threadColumns = sql`threads.*, app.shown_author(author_id, board_id) as by`;

const toShape = ({ personId }: Session, row: ThreadRow) => ({
  id: row.id, boardId: row.boardId, title: row.title, tags: row.tags,
  author: { id: markOf(personId, row.authorId), ...row.by, isMe: row.isMine },
  createdAt: row.createdAt.toISOString(), lastPostAt: row.lastPostAt.toISOString(), replies: row.replies, helpful: row.helpful, isPinned: row.isPinned, isLocked: row.isLocked,
  isAnswered: row.answerId !== null, state: row.state, mine: { isSaved: row.isSaved, isFollowed: row.isFollowed, isMuted: row.isMuted },
});

const excerptOf = (body: string) => {
  const line = body.replace(/\s+/gu, " ");
  const signs = [...line];
  return line.length <= 300 ? line : `${signs.slice(0, 199).join("")}…`.slice(0, 300);
};

/** Pinned ones first count as if they were from far in the future. */
const pinned = 1_000_000_000_000_000;
const places = {
  newest: sql`(extract(epoch from created_at) * 1000)::bigint + case when is_pinned then ${pinned}::bigint else 0 end`,
  active: sql`(extract(epoch from last_post_at) * 1000)::bigint + case when is_pinned then ${pinned}::bigint else 0 end`,
  helpful: sql`helpful::bigint`,
};
const only = { saved: sql`is_saved`, followed: sql`is_followed`, mine: sql`is_mine`, unanswered: sql`answer_id is null` };

export function listThreads(session: Session, { boardId, sort, tag, q, only: wanted, cursor, limit }: z.infer<typeof threadsQuerySchema>): Promise<z.infer<typeof threadsResponseSchema>> {
  const cursors = pageCursors("threads", boardId, sort, tag, q, wanted);
  const after = cursors.read(cursor);
  return inCommunity(session, async (transaction) => {
    if (boardId !== undefined) await findBoard(transaction, boardId);
    const { rows } = await sql<ThreadRow & { place: string }>`
      select ${threadColumns}, place from (
        select *, ${places[sort]} as place from app.my_threads
        where ${boardId === undefined ? sql`board_id in (select id from app.my_board_list where kind <> 'course')` : sql`board_id = ${boardId}`}
          and ${tag === undefined ? sql`true` : sql`tags @> ${[tag]}`}
          and ${q === undefined ? sql`true` : sql`words like '%' || app.search_words(${q}) || '%'`}
          and ${wanted === undefined ? sql`true` : only[wanted]}
      ) threads
      where ${after ? sql`(place, id) < (${after.value}, ${after.id})` : sql`true`}
      order by place desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, id }) => ({ value: Number(place), id }), (row) => ({ ...toShape(session, row), excerpt: excerptOf(row.body) }));
  });
}

async function findBoard(transaction: Transaction<PersonTables>, id: string): Promise<BoardRow> {
  const { rows } = await sql<BoardRow>`select * from app.my_board_list where id = ${id} and reads`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

async function findThreadRow(transaction: Transaction<PersonTables>, id: string): Promise<ThreadRow> {
  const { rows } = await sql<ThreadRow>`select ${threadColumns} from app.my_threads threads where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

async function findThread(session: Session, transaction: Transaction<PersonTables>, id: string): Promise<Thread> {
  const row = await findThreadRow(transaction, id);
  const board = await findBoard(transaction, row.boardId);
  const first = await findPost(session, transaction, row.firstId, { row, board });
  return { ...toShape(session, row), version: row.version, board: toBoard(board), first };
}
export const readThread = (session: Session, id: string): Promise<Thread> => inCommunity(session, (transaction) => findThread(session, transaction, id));

const heldFor = (...texts: readonly string[]) => (texts.some(hasContactDetails) ? "personalDetails" : null);

export const createThread = (session: Session, thread: z.infer<typeof createThreadRequestSchema>, key: string): Promise<Thread> =>
  inCommunity(session, async (transaction) => {
    const { id, boardId, title, body, tags } = thread;
    const made = await once(transaction, { personId: session.personId, kind: "threads.create", key, body: thread }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.create_thread(${id}, ${boardId}, ${title}, ${body}, ${tags}::text[], ${heldFor(title, body, ...tags)}) as id
      `.execute(transaction);
      return rows[0]!.id;
    });
    return findThread(session, transaction, made);
  });

export const saveThreadMine = (session: Session, id: string, { isSaved, isFollowed, isMuted }: z.infer<typeof threadMineRequestSchema>): Promise<Thread> =>
  changing(session, async (transaction) => {
    await sql`select app.save_thread_marks(${id}, ${isSaved}, ${isFollowed}, ${isMuted})`.execute(transaction);
    return findThread(session, transaction, id);
  });

export const acceptAnswer = (session: Session, id: string, { postId }: z.infer<typeof acceptAnswerRequestSchema>): Promise<Thread> =>
  changing(session, async (transaction) => {
    await sql`select app.accept_answer(${id}, ${postId})`.execute(transaction);
    return findThread(session, transaction, id);
  });

// ---- Posts ----

type PostRow = Pick<Post, "id" | "threadId" | "parentId" | "body" | "revision" | "state" | "helpful" | "isHelpfulToMe"> & {
  readonly position: string;
  readonly isFirst: boolean;
  readonly isShown: boolean;
  readonly isMine: boolean;
  readonly authorId: string | null;
  readonly by: Author | null;
  readonly createdAt: Date;
  readonly editedAt: Date | null;
};
interface Around {
  readonly row: ThreadRow;
  readonly board: BoardRow;
}
const postColumns = sql`posts.*, case when is_shown then app.shown_author(author_id, board_id) end as by, marks.count as helpful, marks.is_mine as is_helpful_to_me`;
const fromPosts = sql`app.my_posts posts cross join lateral app.helpful_marks(posts.id) marks`;

function toPost({ personId }: Session, row: PostRow, { row: thread, board }: Around): Post {
  const { id, threadId, parentId, body, revision, state, authorId, by, isMine, isShown } = row;
  const isOpen = state === "visible";
  const canWrite = board.canPost && !thread.isLocked;
  const actions = [
    canWrite && isMine && (isOpen || state === "held") && ("edit" as const),
    isMine && ("delete" as const),
    isShown && !isMine && ("report" as const),
    isShown && !isMine && ("react" as const),
    canWrite && isOpen && thread.state === "visible" && ("reply" as const),
    isOpen && !row.isFirst && (thread.isMine || thread.isTeam) && ("accept" as const),
  ];
  return {
    id, threadId, parentId, body, author: authorId && by ? { id: markOf(personId, authorId), ...by, isMe: isMine } : null, createdAt: row.createdAt.toISOString(),
    editedAt: isShown ? (row.editedAt?.toISOString() ?? null) : null, revision, state, helpful: isShown ? row.helpful : 0, isHelpfulToMe: isShown && row.isHelpfulToMe,
    isAnswer: isShown && thread.answerId === id, actions: actions.filter((action) => action !== false),
  };
}

async function findPost(session: Session, transaction: Transaction<PersonTables>, id: string, around?: Around): Promise<Post> {
  const { rows } = await sql<PostRow>`select ${postColumns} from ${fromPosts} where posts.id = ${id}`.execute(transaction);
  const post = rows[0];
  if (!post) throw new ApiError("NOT_FOUND");
  if (around) return toPost(session, post, around);
  const row = await findThreadRow(transaction, post.threadId);
  return toPost(session, post, { row, board: await findBoard(transaction, row.boardId) });
}

/** Oldest first, so each comes after the one it answers. */
export function listReplies(session: Session, threadId: string, { cursor, limit }: PageQuery): Promise<z.infer<typeof repliesResponseSchema>> {
  const cursors = pageCursors("replies", threadId);
  const after = cursors.read(cursor);
  return inCommunity(session, async (transaction) => {
    const row = await findThreadRow(transaction, threadId);
    const board = await findBoard(transaction, row.boardId);
    const { rows } = await sql<PostRow>`
      select ${postColumns} from ${fromPosts} where thread_id = ${threadId} and not is_first and position > ${after?.value ?? 0} order by position limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ position, id }) => ({ value: Number(position), id }), (post) => toPost(session, post, { row, board }));
  });
}

export const createReply = (session: Session, threadId: string, reply: z.infer<typeof createReplyRequestSchema>, key: string): Promise<Post> =>
  inCommunity(session, async (transaction) => {
    const { id, parentId, body } = reply;
    const made = await once(transaction, { personId: session.personId, kind: "replies.create", key, body: [threadId, reply] }, async () => {
      const { rows } = await sql<{ id: string }>`select app.create_reply(${id}, ${threadId}, ${parentId}, ${body}, ${heldFor(body)}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findPost(session, transaction, made);
  });

export const editPost = (session: Session, id: string, { revision, body, title, tags }: z.infer<typeof editPostRequestSchema>): Promise<Post> =>
  changing(session, async (transaction) => {
    await sql`select app.edit_post(${id}, ${revision}, ${body}, ${title}, ${tags}::text[], ${heldFor(body, title ?? "", ...(tags ?? []))})`.execute(transaction);
    return findPost(session, transaction, id);
  });

export const deletePostQuerySchema = z.object({ revision: z.coerce.number().int().positive() });
export async function deletePost(session: Session, id: string, revision: number): Promise<void> {
  await inCommunity(session, (transaction) => sql`select app.delete_post(${id}, ${revision})`.execute(transaction));
}

/** For the author and moderators, so it is not only for people who take part. */
export function listPostHistory(session: Session, id: string, { cursor, limit }: PageQuery): Promise<z.infer<typeof postHistoryResponseSchema>> {
  const cursors = pageCursors("postHistory", id);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ revision: number; at: Date; body: string; title: string | null }>`
      select * from app.post_history(${id}) where ${after ? sql`revision < ${after.value}` : sql`true`} order by revision desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ revision }) => ({ value: revision, id }), ({ revision, at, body, title }) => ({ revision, at: at.toISOString(), body, ...(title !== null && { title }) }));
  });
}

export async function saveHelpful(session: Session, id: string, isHelpful: boolean): Promise<void> {
  await changing(session, (transaction) => sql`select app.save_helpful(${id}, ${isHelpful})`.execute(transaction));
}

/** Also when it was reported before. The reply is the same, so nobody learns what others did. */
export async function reportPost(session: Session, id: string, { reason, note }: z.infer<typeof reportPostRequestSchema>): Promise<void> {
  await changing(session, (transaction) => sql`select app.report_post(${id}, ${reason}, ${note})`.execute(transaction));
}

// ---- Blocks ----

export async function saveBlock(session: Session, mark: string, isBlocked: boolean): Promise<void> {
  const authorId = authorOf(session.personId, mark);
  await changing(session, (transaction) => sql`select app.save_block(${authorId}, ${isBlocked})`.execute(transaction));
}

export function listBlocks(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof blocksResponseSchema>> {
  const cursors = pageCursors("blocks");
  const after = cursors.read(cursor);
  return inCommunity(session, async (transaction) => {
    const { rows } = await sql<{ id: string; blockedId: string; name: string; blockedAt: Date }>`
      select * from app.my_blocks where ${after ? sql`(blocked_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by blocked_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ blockedAt, id }) => ({ value: blockedAt.getTime(), id }), ({ blockedId, name, blockedAt }) => ({
      authorId: markOf(session.personId, blockedId), name, blockedAt: blockedAt.toISOString(),
    }));
  });
}

// ---- Decisions, as the author sees them ----

type DecisionRow = Omit<Decision, "at" | "until" | "canAppealUntil"> & { readonly at: Date; readonly until: Date | null; readonly canAppealUntil: Date | null };
const toDecision = ({ id, kind, reason, at, until, body, appeal, canAppealUntil }: DecisionRow): Decision => ({
  id, kind, reason, at: at.toISOString(), until: until?.toISOString() ?? null, body, appeal, canAppealUntil: canAppealUntil?.toISOString() ?? null,
});

export function listDecisions(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof decisionsResponseSchema>> {
  const cursors = pageCursors("decisions");
  const after = cursors.read(cursor);
  return inCommunity(session, async (transaction) => {
    const { rows } = await sql<DecisionRow>`
      select * from app.my_decisions where ${after ? sql`(at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ at, id }) => ({ value: at.getTime(), id }), toDecision);
  });
}

export const appealDecision = (session: Session, id: string, message: string): Promise<Decision> =>
  changing(session, async (transaction) => {
    await sql`select app.appeal(${id}, ${message})`.execute(transaction);
    const { rows } = await sql<DecisionRow>`select * from app.my_decisions where id = ${id}`.execute(transaction);
    return toDecision(rows[0]!);
  });
