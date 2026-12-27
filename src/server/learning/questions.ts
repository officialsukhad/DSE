import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type {
  BankQuestion, BankQuestionSummary, bankQuestionsQuerySchema, bankQuestionsResponseSchema, QuestionContent, questionActionRequestSchema,
  saveQuestionRequestSchema,
} from "../../contracts/assessment";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { afterReply } from "../http/after-reply";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import type { PublishingTransaction } from "../publishing/as-staff";
import { once } from "../publishing/once";

/** A tutor's question bank. The database decides whose a question is, and what keeps it from being finished. */
interface Status extends Pick<BankQuestion, "id" | "version" | "latest" | "hasChanges" | "archived" | "isUsed"> {
  readonly updatedAt: Date;
}

const toStatus = ({ id, version, latest, hasChanges, archived, isUsed, updatedAt }: Status) => ({
  id, version, latest, hasChanges, archived, isUsed, updatedAt: updatedAt.toISOString(),
});

async function findQuestion(transaction: PublishingTransaction, id: string): Promise<BankQuestion> {
  const { rows } = await sql<Status & { content: QuestionContent }>`
    select id, version, latest, has_changes, archived, is_used, updated_at, content from app.managed_questions where id = ${id}
  `.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return { ...toStatus(rows[0]), content: rows[0].content };
}

export const readQuestion = (session: Session, id: string): Promise<BankQuestion> =>
  asSignedIn(session, (transaction) => findQuestion(transaction, id));

/** Last changed first. */
export function listQuestions(
  session: Session,
  { subject, topic, difficulty, kind, q, archived, cursor, limit }: z.infer<typeof bankQuestionsQuerySchema>,
): Promise<z.infer<typeof bankQuestionsResponseSchema>> {
  const cursors = pageCursors("bankQuestions", subject, topic, difficulty, kind, q, archived);
  const after = cursors.read(cursor);
  const conditions = [sql`archived = ${archived}`];
  if (subject) conditions.push(sql`content ->> 'subject' = ${subject}`);
  if (topic) conditions.push(sql`lower(content ->> 'topic') = lower(${topic})`);
  if (difficulty) conditions.push(sql`content ->> 'difficulty' = ${difficulty}`);
  if (kind) conditions.push(sql`content @> ${JSON.stringify({ parts: [{ kind }] })}::jsonb`);
  if (q) conditions.push(sql`strpos(search_text, lower(${q})) > 0`);
  if (after) conditions.push(sql`(updated_at, id) < (${new Date(after.value)}, ${after.id})`);
  type Row = Status & Omit<BankQuestionSummary, keyof Status | "updatedAt" | "excerpt"> & { readonly en: string | null; readonly zh: string | null };
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select id, version, latest, has_changes, archived, is_used, updated_at,
        content ->> 'subject' as subject, content ->> 'topic' as topic, content ->> 'difficulty' as difficulty,
        array(select value ->> 'kind' from jsonb_array_elements(content -> 'parts') group by 1 order by 1) as kinds,
        app.marks_of(content) as marks, app.excerpt_of(content, 'en') as en, app.excerpt_of(content, 'zh-HK') as zh
      from (
        select * from app.managed_questions where ${sql.join(conditions, sql` and `)} order by updated_at desc, id desc limit ${limit + 1}
      ) questions
      order by updated_at desc, id desc
    `.execute(transaction);
    return cursors.page(rows, limit, ({ updatedAt, id }) => ({ value: updatedAt.getTime(), id }), (row) => ({
      ...toStatus(row),
      subject: row.subject,
      topic: row.topic,
      difficulty: row.difficulty,
      kinds: row.kinds,
      marks: row.marks,
      excerpt: { en: row.en, "zh-HK": row.zh },
    }));
  });
}

export const createQuestion = (session: Session, content: QuestionContent, key: string): Promise<BankQuestion> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "questions.create", key, body: content }, async () => {
      const { rows } = await sql<{ id: string }>`select app.create_question(${JSON.stringify(content)}::jsonb) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findQuestion(transaction, id);
  });

export const saveQuestion = (session: Session, id: string, { version, content }: z.infer<typeof saveQuestionRequestSchema>): Promise<BankQuestion> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_question(${id}, ${version}, ${JSON.stringify(content)}::jsonb)`.execute(transaction);
    return findQuestion(transaction, id);
  });

export async function actOnQuestion(
  session: Session,
  id: string,
  request: z.infer<typeof questionActionRequestSchema>,
  key: string,
): Promise<BankQuestion> {
  const question = await asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "questions.act", key, body: [id, request] }, async () => {
      const reason = request.action === "correct" ? request.reason : null;
      await sql`
        select app.act_on_question(${id}, ${request.action}, ${request.version}, ${reason}, ${hasProof(session)}, ${requestId()})
      `.execute(transaction);
      return id;
    });
    return findQuestion(transaction, id);
  });
  // Marks the submitted attempts again.
  if (request.action === "correct") afterReply("jobs.failed", wakeJobs);
  return question;
}
