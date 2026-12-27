import "server-only";
import { createHash } from "node:crypto";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { commitImportRequestSchema, QuestionImport, questionImportsResponseSchema } from "../../contracts/assessment";
import type { pageQuerySchema } from "../../contracts/api";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { readWhole } from "../files/files";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";
import { checkRows, picturesIn, readRows } from "./import-rows";

/** Questions from a CSV file: checked first, then saved all together, and archived again if they were not used. */
type Row = Omit<QuestionImport, "createdAt"> & { readonly createdAt: Date; readonly fileId: string };

async function findImport(transaction: Transaction<PersonTables>, id: string): Promise<Row> {
  const { rows } = await sql<Row>`select * from app.my_question_imports where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

const toSummary = ({ id, version, fileName, state, createdAt, counts, hash, canCommit, canReverse }: Omit<Row, "problems">) => ({
  id, version, fileName, state, createdAt: createdAt.toISOString(), counts, hash, canCommit, canReverse,
});
const toImport = ({ problems, ...row }: Row): QuestionImport => ({ ...toSummary(row), problems });

/** Newest first. */
export function listImports(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof questionImportsResponseSchema>> {
  const cursors = pageCursors("questionImports");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Omit<Row, "problems">>`
      select id, version, file_id, file_name, state, created_at, counts, hash, can_commit, can_reverse from app.my_question_imports
      where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toSummary);
  });
}

/** Checks the file if nobody finished that yet, such as after a server that stopped in between. */
export async function readImport(session: Session, id: string): Promise<QuestionImport> {
  const found = await asSignedIn(session, (transaction) => findImport(transaction, id));
  if (found.state !== "checking") return toImport(found);
  // Not in a transaction, because it reads the storage.
  const rows = readRows(await readWhole(session, found.fileId));
  return asSignedIn(session, async (transaction) => {
    if (rows) {
      const externalIds = rows.flatMap(({ cells }) => cells?.external_id || []);
      const { rows: known } = await sql<{ id: string }>`select id from app.known_external_ids(${externalIds}::text[]) as id`.execute(transaction);
      const { rows: subjects } = await sql<{ key: string }>`select key from app.known_subjects() as key`.execute(transaction);
      const { rows: pictures } = await sql<{ id: string }>`select id from app.ready_pictures(${picturesIn(rows)}::uuid[]) as id`.execute(transaction);
      const checked = checkRows(rows, {
        externalIds: new Set(known.map((row) => row.id)), subjects: new Set(subjects.map(({ key }) => key)), pictures: new Set(pictures.map((row) => row.id)),
      });
      const questions = JSON.stringify(checked.questions);
      const hash = createHash("sha256").update(questions).digest("hex");
      await sql`
        select app.end_import_check(${id}, ${JSON.stringify(checked.counts)}::jsonb, ${JSON.stringify(checked.problems)}::jsonb, ${questions}::jsonb, ${hash})
      `.execute(transaction);
    } else {
      await sql`select app.end_import_check(${id}, null, null, null, null)`.execute(transaction);
    }
    return toImport(await findImport(transaction, id));
  });
}

export async function startImport(session: Session, fileId: string, key: string): Promise<QuestionImport> {
  const id = await asSignedIn(session, (transaction) =>
    once(transaction, { personId: session.personId, kind: "questionImports.start", key, body: fileId }, async () => {
      const { rows } = await sql<{ id: string }>`select app.start_import(${fileId}) as id`.execute(transaction);
      return rows[0]!.id;
    }),
  );
  return readImport(session, id);
}

export const commitImport = (session: Session, id: string, { version, hash }: z.infer<typeof commitImportRequestSchema>, key: string): Promise<QuestionImport> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "questionImports.commit", key, body: [id, version, hash] }, async () => {
      await sql`select app.commit_import(${id}, ${version}, ${hash}, ${requestId()})`.execute(transaction);
      return id;
    });
    return toImport(await findImport(transaction, id));
  });

export const reverseImport = (session: Session, id: string, version: number, key: string): Promise<QuestionImport> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "questionImports.reverse", key, body: [id, version] }, async () => {
      await sql`select app.reverse_import(${id}, ${version}, ${requestId()})`.execute(transaction);
      return id;
    });
    return toImport(await findImport(transaction, id));
  });
