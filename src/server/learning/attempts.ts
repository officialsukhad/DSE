import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  Attempt, attemptsQuerySchema, attemptsResponseSchema, AttemptSummary, practiceTopicsResponseSchema, Result, saveAnswerRequestSchema, SavedAnswer,
  startAttemptRequestSchema, StudentTest, testsQuerySchema, testsResponseSchema,
} from "../../contracts/assessment";
import type { Locale } from "../../i18n/locales";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/**
 * Tests that a student can start, their attempts and results. The database builds a paper from the parts that a student may
 * see, marks the answers, and gives the answer key only with a result.
 */
type Words = Readonly<Record<Locale, string>>;

/**
 * Submits what ended meanwhile, and saves that. It is a transaction of its own, because the request after it may be refused,
 * which would undo it.
 */
export const endAttempts = (session: Session): Promise<unknown> =>
  asSignedIn(session, (transaction) => sql`select app.end_attempts()`.execute(transaction));

type TestRow = Omit<StudentTest, "title" | "courseTitle"> & { readonly title: Words; readonly courseTitle: Words; readonly finishedAt: Date };

/** The tests of the student's open courses, the newest first. */
export async function listTests(
  session: Session,
  { locale, kind, courseId, cursor, limit }: z.infer<typeof testsQuerySchema>,
): Promise<z.infer<typeof testsResponseSchema>> {
  const cursors = pageCursors("tests", kind, courseId);
  const after = cursors.read(cursor);
  const conditions = [sql`true`];
  if (kind) conditions.push(sql`kind = ${kind}`);
  if (courseId) conditions.push(sql`course_id = ${courseId}`);
  if (after) conditions.push(sql`(finished_at, id) < (${new Date(after.value)}, ${after.id})`);
  await endAttempts(session);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<TestRow>`
      select * from app.my_tests where ${sql.join(conditions, sql` and `)} order by finished_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ finishedAt, id }) => ({ value: finishedAt.getTime(), id }), (row) => ({
      id: row.id,
      courseId: row.courseId,
      courseTitle: row.courseTitle[locale],
      title: row.title[locale],
      kind: row.kind,
      minutes: row.minutes,
      questions: row.questions,
      marks: row.marks,
      attemptsLeft: row.attemptsLeft,
      openAttemptId: row.openAttemptId,
      lastAttemptId: row.lastAttemptId,
    }));
  });
}

export async function listPracticeTopics(session: Session, locale: Locale): Promise<z.infer<typeof practiceTopicsResponseSchema>> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<z.infer<typeof practiceTopicsResponseSchema>["items"][number]>`
      select subject, ${locale === "en" ? sql`name_en` : sql`name_zh`} as subject_name, topic, questions
      from app.my_practice_topics order by subject_name, subject, topic
    `.execute(transaction),
  );
  return { items: rows };
}

async function readPaper(transaction: Transaction<PersonTables>, id: string, locale: Locale): Promise<Attempt> {
  const { rows } = await sql<{ paper: Attempt }>`select app.attempt_paper(${id}, ${locale}) as paper`.execute(transaction);
  return rows[0]!.paper;
}

async function readFinished(transaction: Transaction<PersonTables>, id: string, locale: Locale): Promise<Result> {
  const { rows } = await sql<{ result: Result }>`select app.attempt_result(${id}, ${locale}) as result`.execute(transaction);
  return rows[0]!.result;
}

type Start = z.infer<typeof startAttemptRequestSchema>;

function startWith(request: Start) {
  switch (request.from) {
    case "test":
      return sql<{ id: string }>`select app.start_test(${request.testId}, ${request.extraPercent}) as id`;
    case "practice": {
      const { subject, topics, difficulty, count } = request;
      return sql<{ id: string }>`select app.start_practice(${subject}, ${topics}::text[], ${difficulty}, ${count}) as id`;
    }
    case "mistakes":
      return sql<{ id: string }>`select app.start_mistakes(${request.mistakeIds}::uuid[]) as id`;
  }
}

export const startAttempt = (session: Session, request: Start, key: string, locale: Locale): Promise<Attempt> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "attempts.start", key, body: request }, async () => {
      const { rows } = await startWith(request).execute(transaction);
      return rows[0]!.id;
    });
    return readPaper(transaction, id, locale);
  });

export async function readAttempt(session: Session, id: string, locale: Locale): Promise<Attempt> {
  await endAttempts(session);
  return asSignedIn(session, (transaction) => readPaper(transaction, id, locale));
}

export async function saveAnswer(
  session: Session,
  { attemptId, partId, revision, answer, isFlagged, seconds }: z.infer<typeof saveAnswerRequestSchema> & { readonly attemptId: string; readonly partId: string },
): Promise<SavedAnswer> {
  const { rows } = await asSignedIn(session, (transaction) =>
    sql<{ saved: SavedAnswer }>`
      select app.save_answer(${attemptId}, ${partId}, ${revision}, ${answer && JSON.stringify(answer)}::jsonb, ${isFlagged}, ${seconds}) as saved
    `.execute(transaction),
  );
  return rows[0]!.saved;
}

/** Once. A repeat gets the same result. */
export const submitAttempt = (session: Session, id: string, locale: Locale): Promise<Result> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.submit_attempt(${id})`.execute(transaction);
    return readFinished(transaction, id, locale);
  });

export async function readResult(session: Session, id: string, locale: Locale): Promise<Result> {
  await endAttempts(session);
  return asSignedIn(session, (transaction) => readFinished(transaction, id, locale));
}

export const markOwnAnswer = (session: Session, attemptId: string, partId: string, marks: number, locale: Locale): Promise<Result> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.mark_own_answer(${attemptId}, ${partId}, ${marks})`.execute(transaction);
    return readFinished(transaction, attemptId, locale);
  });

type SummaryRow = Omit<AttemptSummary, "title" | "startedAt"> & { readonly title: Words; readonly startedAt: Date };

/** Newest first. Those of courses that ended stay in the list, with their marks. */
export async function listAttempts(
  session: Session,
  { locale, cursor, limit }: z.infer<typeof attemptsQuerySchema>,
): Promise<z.infer<typeof attemptsResponseSchema>> {
  const cursors = pageCursors("attempts");
  const after = cursors.read(cursor);
  await endAttempts(session);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SummaryRow>`
      select id, title, state, started_at, marks::float8 as marks, out_of, app.can_open_attempt(id) as can_open from app.my_attempts
      where ${after ? sql`(started_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by started_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ startedAt, id }) => ({ value: startedAt.getTime(), id }), (row) => ({
      ...row,
      title: row.title[locale],
      startedAt: row.startedAt.toISOString(),
    }));
  });
}
