import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import {
  maximumWorkVersions, type savedWorkSchema, type saveWorkRequestSchema, type selfCheckRequestSchema, type StudentTask, type StudentTaskSummary,
  type tasksQuerySchema, type tasksResponseSchema, type WrittenWork, type writtenWorksQuerySchema, type writtenWorksResponseSchema,
} from "../../contracts/marking";
import type { Locale } from "../../i18n/locales";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/** What a student writes for a task. The marking scheme comes from the database only after the first submission. */
type Words = Readonly<Record<Locale, string>>;

/** After every date. A later one comes first here, so tasks without a date are in the order of the newest. */
const noDate = 8e15;

type TaskRow = Pick<StudentTaskSummary, "id" | "courseId" | "kind" | "state"> & {
  readonly courseTitle: Words;
  readonly title: Words;
  readonly dueAt: Date | null;
  readonly rank: number;
};

/** The tasks that the student can open: by date, then those without one, the newest first. */
export function listStudentTasks(
  session: Session,
  { locale, kind, courseId, cursor, limit }: z.infer<typeof tasksQuerySchema>,
): Promise<z.infer<typeof tasksResponseSchema>> {
  const cursors = pageCursors("tasks", kind, courseId);
  const after = cursors.read(cursor);
  const conditions = [sql`true`];
  if (kind) conditions.push(sql`kind = ${kind}`);
  if (courseId) conditions.push(sql`course_id = ${courseId}`);
  if (after) conditions.push(sql`(rank, id) > (${after.value}::float8, ${after.id})`);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<TaskRow>`
      select * from (
        select id, course_id, course_title, content -> 'title' as title, content ->> 'kind' as kind, due_at,
          case when versions > 0 then 'submitted' when work_id is not null then 'draft' else 'notStarted' end as state,
          floor(coalesce(extract(epoch from due_at) * 1000, ${noDate}::numeric - extract(epoch from finished_at) * 1000))::float8 as rank
        from app.open_tasks()
      ) tasks
      where ${sql.join(conditions, sql` and `)} order by rank, id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ rank, id }) => ({ value: rank, id }), (row) => ({
      id: row.id,
      courseId: row.courseId,
      courseTitle: row.courseTitle[locale],
      title: row.title[locale],
      kind: row.kind,
      dueAt: row.dueAt?.toISOString() ?? null,
      state: row.state,
    }));
  });
}

async function showTask(transaction: Transaction<PersonTables>, id: string, locale: Locale): Promise<StudentTask> {
  const { rows } = await sql<{ task: StudentTask }>`select app.show_task(${id}, ${locale}, ${maximumWorkVersions}) as task`.execute(transaction);
  return rows[0]!.task;
}

export const readStudentTask = (session: Session, id: string, locale: Locale): Promise<StudentTask> =>
  asSignedIn(session, (transaction) => showTask(transaction, id, locale));

export async function saveWork(
  session: Session,
  taskId: string,
  { revision, plan, paragraphs, fileIds }: z.infer<typeof saveWorkRequestSchema>,
): Promise<z.infer<typeof savedWorkSchema>> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<{ saved: z.infer<typeof savedWorkSchema> }>`
      select app.save_work(${taskId}, ${revision}, ${plan}, ${JSON.stringify(paragraphs)}::jsonb, ${fileIds}::uuid[], ${maximumWorkVersions}) as saved
    `.execute(transaction),
  );
  return rows[0]!.saved;
}

/** The same draft again makes no new version. */
export const submitWork = (session: Session, taskId: string, revision: number, key: string, locale: Locale): Promise<StudentTask> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "tasks.submit", key, body: [taskId, revision] }, async () => {
      await sql`select app.submit_work(${taskId}, ${revision}, ${maximumWorkVersions})`.execute(transaction);
      return taskId;
    });
    return showTask(transaction, taskId, locale);
  });

export const checkOwnWork = (
  session: Session,
  { taskId, number, check, locale }: { readonly taskId: string; readonly number: number; readonly check: z.infer<typeof selfCheckRequestSchema>; readonly locale: Locale },
): Promise<StudentTask> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.check_own_work(${taskId}, ${number}, ${JSON.stringify(check)}::jsonb)`.execute(transaction);
    return showTask(transaction, taskId, locale);
  });

// ---- After the task closed to them ----

interface WrittenRow {
  readonly id: string;
  readonly taskId: string;
  readonly title: Words;
  readonly kind: WrittenWork["kind"];
  readonly savedAt: Date;
  readonly submittedAt: Date | null;
  readonly changedAt: Date;
}

const toWritten = ({ taskId, title, kind, savedAt, submittedAt }: WrittenRow, locale: Locale) => ({
  taskId, kind, title: title[locale], savedAt: savedAt.toISOString(), submittedAt: submittedAt?.toISOString() ?? null,
});

/** Last changed first. */
export function listWrittenWork(
  session: Session,
  { locale, cursor, limit }: z.infer<typeof writtenWorksQuerySchema>,
): Promise<z.infer<typeof writtenWorksResponseSchema>> {
  const cursors = pageCursors("writtenWork");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<WrittenRow>`
      select id, task_id, title, kind, saved_at, submitted_at, changed_at from app.my_written_work
      where ${after ? sql`(changed_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by changed_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ changedAt, id }) => ({ value: changedAt.getTime(), id }), (row) => toWritten(row, locale));
  });
}

/** The student's own words and nothing of the task but its title. */
export function readWrittenWork(session: Session, taskId: string, locale: Locale): Promise<WrittenWork> {
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<WrittenRow & WrittenWork["draft"]>`select * from app.my_written_work where task_id = ${taskId}`.execute(transaction);
    const [work] = rows;
    if (!work) throw new ApiError("NOT_FOUND");
    const { rows: versions } = await sql<Omit<WrittenWork["versions"][number], "submittedAt"> & { submittedAt: Date }>`
      select number, submitted_at, is_late, paragraphs from app.my_written_versions where work_id = ${work.id} order by number desc
    `.execute(transaction);
    return {
      ...toWritten(work, locale),
      draft: { plan: work.plan, paragraphs: work.paragraphs },
      versions: versions.map((version) => ({ ...version, submittedAt: version.submittedAt.toISOString() })),
    };
  });
}
