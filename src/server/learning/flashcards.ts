import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import {
  cardBoxDays, type createFlashcardRequestSchema, type Flashcard, type flashcardsQuerySchema, type flashcardsResponseSchema, type rateFlashcardRequestSchema,
  type saveFlashcardRequestSchema,
} from "../../contracts/assessment";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/** Agreed with the pages' side. */
const mostCards = 5000;

const columns = sql`id, version, front, back, subject, topic, note_id, box, due_on, last_rating`;

async function findCard(transaction: Transaction<PersonTables>, id: string): Promise<Flashcard> {
  const { rows } = await sql<Flashcard>`select ${columns} from app.my_flashcards where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

/** Those that are due, the oldest first. Otherwise all, the newest first. `dueCount` counts every card that is due. */
export function listCards(
  session: Session,
  { due, subject, q, cursor, limit }: z.infer<typeof flashcardsQuerySchema>,
): Promise<z.infer<typeof flashcardsResponseSchema>> {
  const cursors = pageCursors("flashcards", due, subject, q);
  const after = cursors.read(cursor);
  const conditions = [due ? sql`is_due` : sql`true`];
  if (subject) conditions.push(sql`subject = ${subject}`);
  if (q) conditions.push(sql`strpos(search_text, lower(${q})) > 0`);
  if (after) conditions.push(due ? sql`(rank, id) > (${after.value}::bigint, ${after.id})` : sql`(created_at, id) < (${new Date(after.value)}, ${after.id})`);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Flashcard & { rank: number; createdAt: Date }>`
      select ${columns}, rank, created_at from app.my_flashcards where ${sql.join(conditions, sql` and `)}
      order by ${due ? sql`rank, id` : sql`created_at desc, id desc`} limit ${limit + 1}
    `.execute(transaction);
    const { rows: counted } = await sql<{ count: number }>`select count(*)::integer as count from app.my_flashcards where is_due`.execute(transaction);
    const page = cursors.page(rows, limit, ({ id, rank, createdAt }) => ({ value: due ? rank : createdAt.getTime(), id }), (row): Flashcard => ({
      id: row.id, version: row.version, front: row.front, back: row.back, subject: row.subject, topic: row.topic, noteId: row.noteId, box: row.box,
      dueOn: row.dueOn, lastRating: row.lastRating,
    }));
    return { ...page, dueCount: counted[0]!.count };
  });
}

export const createCard = (session: Session, card: z.infer<typeof createFlashcardRequestSchema>, key: string): Promise<Flashcard> =>
  asSignedIn(session, async (transaction) => {
    const { id, front, back, subject, topic, noteId } = card;
    await once(transaction, { personId: session.personId, kind: "flashcards.create", key, body: card }, async () => {
      await sql`select app.create_flashcard(${id}, ${front}, ${back}, ${subject}, ${topic}, ${noteId}, ${mostCards})`.execute(transaction);
      return id;
    });
    return findCard(transaction, id);
  });

export const saveCard = (
  session: Session,
  id: string,
  { version, front, back, subject, topic }: z.infer<typeof saveFlashcardRequestSchema>,
): Promise<Flashcard> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_flashcard(${id}, ${version}, ${front}, ${back}, ${subject}, ${topic})`.execute(transaction);
    return findCard(transaction, id);
  });

/** Moves the card to its next box. */
export const rateCard = (session: Session, id: string, { version, rating }: z.infer<typeof rateFlashcardRequestSchema>, key: string): Promise<Flashcard> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "flashcards.rate", key, body: [id, version, rating] }, async () => {
      await sql`select app.rate_flashcard(${id}, ${version}, ${rating}, ${[...cardBoxDays]}::integer[])`.execute(transaction);
      return id;
    });
    return findCard(transaction, id);
  });

export async function deleteCard(session: Session, id: string): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.delete_flashcard(${id})`.execute(transaction));
}
