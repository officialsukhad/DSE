import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  createRevisionTaskRequestSchema, RevisionTask, revisionTasksQuerySchema, revisionTasksResponseSchema, saveRevisionTaskRequestSchema,
} from "../../contracts/assessment";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/** Agreed with the pages' side. */
export const mostTasks = 1000;

interface Row extends Pick<RevisionTask, "id" | "version" | "title" | "dueOn" | "isDone"> {
  readonly rank: number;
  readonly about: RevisionTask["about"]["kind"];
  readonly mistakeId: string;
  readonly attemptId: string;
  readonly courseId: string;
  readonly lessonId: string;
}

function toTask({ id, version, title, dueOn, isDone, about, mistakeId, attemptId, courseId, lessonId }: Row): RevisionTask {
  const task = { id, version, title, dueOn, isDone };
  switch (about) {
    case "mistake":
      return { ...task, about: { kind: about, mistakeId } };
    case "attempt":
      return { ...task, about: { kind: about, attemptId } };
    case "lesson":
      return { ...task, about: { kind: about, courseId, lessonId } };
    case "none":
      return { ...task, about: { kind: about } };
  }
}

async function findTask(transaction: Transaction<PersonTables>, id: string): Promise<RevisionTask> {
  const { rows } = await sql<Row>`select * from app.my_revision_tasks where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toTask(rows[0]);
}

/** Open ones by date, then those without a date, then done ones. */
export function listTasks(
  session: Session,
  { done, cursor, limit }: z.infer<typeof revisionTasksQuerySchema>,
): Promise<z.infer<typeof revisionTasksResponseSchema>> {
  const cursors = pageCursors("revisionTasks", done);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.my_revision_tasks
      where ${done === undefined ? sql`true` : sql`is_done = ${done}`}
        and ${after ? sql`(rank, id) > (${after.value}::bigint, ${after.id})` : sql`true`}
      order by rank, id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ rank, id }) => ({ value: rank, id }), toTask);
  });
}

export const createTask = (session: Session, task: z.infer<typeof createRevisionTaskRequestSchema>, key: string): Promise<RevisionTask> =>
  asSignedIn(session, async (transaction) => {
    const { id, title, dueOn, about } = task;
    const made = await once(transaction, { personId: session.personId, kind: "revisionTasks.create", key, body: task }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.create_revision_task(${id}, ${title}, ${dueOn}::date, ${JSON.stringify(about)}::jsonb, ${mostTasks}) as id
      `.execute(transaction);
      return rows[0]!.id;
    });
    return findTask(transaction, made);
  });

export const saveTask = (
  session: Session,
  id: string,
  { version, title, dueOn, isDone }: z.infer<typeof saveRevisionTaskRequestSchema>,
): Promise<RevisionTask> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_revision_task(${id}, ${version}, ${title}, ${dueOn}::date, ${isDone})`.execute(transaction);
    return findTask(transaction, id);
  });

export async function deleteTask(session: Session, id: string): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.delete_revision_task(${id})`.execute(transaction));
}
