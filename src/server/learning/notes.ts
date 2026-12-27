import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  createNoteRequestSchema, foldersResponseSchema, folderSchema, Note, NotePlace, notesQuerySchema, notesResponseSchema, saveNoteRequestSchema,
} from "../../contracts/learning";
import type { Locale } from "../../i18n/locales";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/** A student's own notes. The database gives them to nobody else. Nobody has confirmed these numbers. */
const mostNotes = 5000;
const mostFolders = 100;

interface NoteRow extends Pick<Note, "id" | "version" | "kind" | "text" | "colour" | "folderId"> {
  readonly place: NotePlace["kind"];
  readonly courseId: string;
  readonly lessonId: string;
  readonly videoId: string | null;
  readonly atSeconds: number | null;
  readonly documentId: string;
  readonly number: number;
  readonly page: number;
  readonly areas: Extract<NotePlace, { kind: "document" }>["areas"];
  readonly quote: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly rank: string;
}

function toPlace(row: NoteRow, canOpen: boolean): NotePlace {
  if (row.place === "none") return { kind: "none" };
  const { courseId, lessonId, videoId, atSeconds, documentId, number, page, areas, quote } = row;
  if (row.place === "lesson") return { kind: "lesson", courseId, lessonId, videoId, atSeconds };
  return { kind: "document", documentId, number, page, areas, quote: canOpen ? quote : null };
}

/** Adds the name of each place, and whether it still opens. */
async function toNotes(transaction: Transaction<PersonTables>, rows: readonly NoteRow[], locale: Locale): Promise<Map<string, Note>> {
  const { rows: places } = await sql<{ id: string; title: Record<Locale, string> | null; canOpen: boolean }>`
    select * from app.places_of_notes(${rows.map(({ id }) => id)}::uuid[])
  `.execute(transaction);
  const known = new Map(places.map((place) => [place.id, place]));
  return new Map(
    rows.map((row) => {
      const { id, version, kind, text, colour, folderId, createdAt, updatedAt } = row;
      // Deleted by another tab a moment ago.
      const { title, canOpen } = known.get(id) ?? { title: null, canOpen: false };
      return [
        id,
        {
          id, version, kind, text, colour, folderId,
          place: toPlace(row, canOpen),
          placeTitle: title && title[locale],
          canOpenPlace: canOpen,
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
        },
      ];
    }),
  );
}

async function findNote(transaction: Transaction<PersonTables>, id: string, locale: Locale): Promise<Note> {
  const { rows } = await sql<NoteRow>`select * from app.my_notes where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return (await toNotes(transaction, rows, locale)).get(id)!;
}

export const readNote = (session: Session, id: string, locale: Locale): Promise<Note> =>
  asSignedIn(session, (transaction) => findNote(transaction, id, locale));

/** Last changed first. Those of one document or lesson are in its order. */
export function listNotes(session: Session, query: z.infer<typeof notesQuerySchema>): Promise<z.infer<typeof notesResponseSchema>> {
  const { locale, cursor, limit, kind, folderId, courseId, lessonId, documentId, number, q } = query;
  const inOrder = documentId !== undefined || lessonId !== undefined;
  const cursors = pageCursors("notes", kind, folderId, courseId, lessonId, documentId, number, q);
  const after = cursors.read(cursor);
  const conditions = [sql`true`];
  if (kind) conditions.push(sql`kind = ${kind}`);
  if (folderId) conditions.push(sql`folder_id = ${folderId}`);
  if (courseId) conditions.push(sql`course_id = ${courseId}`);
  if (lessonId) conditions.push(sql`lesson_id = ${lessonId}`);
  if (documentId) conditions.push(sql`document_id = ${documentId}`);
  if (number) conditions.push(sql`number = ${number}`);
  if (q) conditions.push(sql`(strpos(lower(text), lower(${q})) > 0 or strpos(lower(quote), lower(${q})) > 0)`);
  if (after) conditions.push(inOrder ? sql`(rank, id) > (${after.value}::bigint, ${after.id})` : sql`(updated_at, id) < (${new Date(after.value)}, ${after.id})`);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<NoteRow>`
      select * from app.my_notes where ${sql.join(conditions, sql` and `)}
      order by ${inOrder ? sql`rank, id` : sql`updated_at desc, id desc`} limit ${limit + 1}
    `.execute(transaction);
    const notes = await toNotes(transaction, rows, locale);
    return cursors.page(rows, limit, ({ id, rank, updatedAt }) => ({ value: inOrder ? Number(rank) : updatedAt.getTime(), id }), ({ id }) => notes.get(id)!);
  });
}

export function createNote(session: Session, note: z.infer<typeof createNoteRequestSchema>, key: string, locale: Locale): Promise<Note> {
  const { id, kind, text, colour, folderId, place } = note;
  return asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "notes.create", key, body: note }, async () => {
      await sql`
        select app.create_note(${id}, ${kind}, ${text}, ${colour}, ${folderId}, ${JSON.stringify(place)}::jsonb, ${mostNotes})
      `.execute(transaction);
      return id;
    });
    return findNote(transaction, id, locale);
  });
}

export function saveNote(session: Session, id: string, note: z.infer<typeof saveNoteRequestSchema>, locale: Locale): Promise<Note> {
  const { version, kind, text, colour, folderId } = note;
  return asSignedIn(session, async (transaction) => {
    await sql`select app.save_note(${id}, ${version}, ${kind}, ${text}, ${colour}, ${folderId})`.execute(transaction);
    return findNote(transaction, id, locale);
  });
}

export async function deleteNote(session: Session, id: string): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.delete_note(${id})`.execute(transaction));
}

type Folder = z.infer<typeof folderSchema>;

export async function listFolders(session: Session): Promise<z.infer<typeof foldersResponseSchema>> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<Folder>`select * from app.my_note_folders order by lower(name), id limit ${mostFolders}`.execute(transaction),
  );
  return { items: rows };
}

export function saveFolder(session: Session, id: string, name: string): Promise<Folder> {
  return asSignedIn(session, async (transaction) => {
    await sql`select app.save_note_folder(${id}, ${name}, ${mostFolders})`.execute(transaction);
    const { rows } = await sql<Folder>`select * from app.my_note_folders where id = ${id}`.execute(transaction);
    return rows[0]!;
  });
}

export async function deleteFolder(session: Session, id: string): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.delete_note_folder(${id})`.execute(transaction));
}
