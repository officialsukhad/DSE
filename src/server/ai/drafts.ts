import "server-only";
import { randomUUID } from "node:crypto";
import { sql, type Transaction } from "kysely";
import { z } from "zod";
import { questionContentSchema, type QuestionContent } from "../../contracts/assessment";
import type { AiDraft, aiDraftsQuerySchema, aiDraftsResponseSchema, askDraftRequestSchema, keepDraftRequestSchema } from "../../contracts/assistant";
import type { Locale } from "../../i18n/locales";
import { withoutContactDetails } from "../community/words";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { fingerprint } from "../identity/codes";
import type { Session } from "../identity/session";
import { hasStaffHelp } from "../staff-help";
import { requireAi } from "./provider";
import { inLanguage, ownLanguage, toPieces, usedPieces, withAi, type FoundPiece, type RawSource } from "./tutor";

/** Drafts that a tutor asks for, from their own course. Nothing here is used anywhere until the tutor keeps and finishes it. */

type Database = Transaction<PersonTables>;
type DraftRow = Omit<AiDraft, "createdAt" | "sources"> & { readonly createdAt: Date; readonly sources: RawSource[] };
const toDraft = ({ createdAt, sources, ...row }: DraftRow, locale: Locale): AiDraft => ({ ...row, createdAt: createdAt.toISOString(), sources: inLanguage(sources, locale) });
const fields = sql.raw("id, course_id, kind, state, created_at, questions, text, sources, kept_question_ids");

export function listDrafts(session: Session, { courseId, cursor, limit }: z.infer<typeof aiDraftsQuerySchema>): Promise<z.infer<typeof aiDraftsResponseSchema>> {
  const cursors = pageCursors("aiDrafts", courseId);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<DraftRow>`
      select ${fields} from app.my_drafts
      where ${courseId ? sql`course_id = ${courseId}` : sql`true`} and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    const locale = await ownLanguage(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), (row) => toDraft(row, locale));
  });
}

async function findDraft(transaction: Database, id: string): Promise<AiDraft> {
  const { rows } = await sql<DraftRow>`select ${fields} from app.my_drafts where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toDraft(rows[0], await ownLanguage(transaction));
}
export const readDraft = (session: Session, id: string): Promise<AiDraft> => asSignedIn(session, (transaction) => findDraft(transaction, id));

// ---- What a provider may answer. Unknown fields are dropped, and every identifier is ours. ----

const words = z.object({ en: z.string().trim().max(5000).nullish(), "zh-HK": z.string().trim().max(5000).nullish() }).refine((text) => Boolean(text.en ?? text["zh-HK"]));
const partShape = { marks: z.int().min(1).max(100), prompt: words, explanation: words.nullish() };
const decimal = z.string().regex(/^-?\d{1,12}(\.\d{1,8})?$/u);
const questionSchema = z.object({
  topic: z.string().trim().min(1).max(100),
  difficulty: z.enum(["easy", "medium", "hard"]),
  stem: words.nullish(),
  parts: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ ...partShape, kind: z.literal("choice"), options: z.array(words).min(2).max(8), correct: z.array(z.int().min(0).max(7)).min(1) }),
        z.object({ ...partShape, kind: z.literal("number"), answer: decimal, tolerance: decimal.default("0"), unit: z.string().trim().max(30).default("") }),
        z.object({ ...partShape, kind: z.literal("written"), guide: words }),
      ]),
    )
    .min(1)
    .max(10),
});
const sources = z.array(z.int()).max(100).default([]);
const questionsSchema = z.object({ questions: z.array(questionSchema).min(1).max(10), sources });
const textSchema = z.object({ text: z.string().trim().min(1).max(20_000), sources });

const toBlocks = (text: z.infer<typeof words> | null | undefined) => {
  const one = (typed: string | null | undefined) => (typed ? [{ kind: "text" as const, text: typed }] : null);
  return { en: one(text?.en), "zh-HK": one(text?.["zh-HK"]) };
};

/** An ordinary question. The rights stay for the tutor to settle, as the note says. */
export function toQuestion(subject: string, { topic, difficulty, stem, parts }: z.infer<typeof questionSchema>): QuestionContent {
  return questionContentSchema.parse({
    subject, topic, difficulty, paper: null, rights: { kind: "ownWork", note: "AI draft / AI 草稿" }, stem: toBlocks(stem),
    parts: parts.map((part) => {
      const shape = { id: randomUUID(), marks: part.marks, prompt: toBlocks(part.prompt), explanation: toBlocks(part.explanation) };
      if (part.kind === "number") return { ...shape, kind: part.kind, answer: part.answer, tolerance: part.tolerance, unit: part.unit };
      if (part.kind === "written") return { ...shape, kind: part.kind, guide: toBlocks(part.guide), canAttach: false };
      const options = part.options.map((option) => ({ id: randomUUID(), content: toBlocks(option) }));
      return { ...shape, kind: part.kind, options, correctIds: [...new Set(part.correct)].flatMap((place) => options[place]?.id ?? []) };
    }),
  });
}

/** The page makes the identifier, so a repeat gives the same draft. */
export async function askDraft(session: Session, body: z.infer<typeof askDraftRequestSchema>): Promise<AiDraft> {
  const provider = requireAi();
  const { id, courseId, kind, lessonIds, documentIds, count } = body;
  if (kind === "feedback" && !hasStaffHelp()) throw new ApiError("FEATURE_UNAVAILABLE");
  const begun = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ begun: { known: true } | { known: false; useId: string; subject: string; pieces: FoundPiece[] } }>`
      select app.begin_draft(${id}, ${courseId}, ${kind}, ${fingerprint(JSON.stringify(body))}, ${lessonIds}::uuid[], ${documentIds}::uuid[], ${provider.mostCents}) as begun
    `.execute(transaction);
    return { ...rows[0]!.begun, language: await ownLanguage(transaction) };
  });
  if (begun.known) return readDraft(session, id);

  const { useId, subject, pieces, language } = begun;
  const save = async (transaction: Database, cents: number | null, questions: QuestionContent[] | null, text: string | null, used: readonly number[]) => {
    await sql`
      select app.end_draft(${id}, ${useId}, ${cents}, ${questions === null ? null : JSON.stringify(questions)}::jsonb, ${text}, ${JSON.stringify(usedPieces(used, pieces, 20))}::jsonb)
    `.execute(transaction);
    return findDraft(transaction, id);
  };
  const request = { task: "draft", kind, subject, instructions: withoutContactDetails(body.instructions), count: kind === "questions" ? (count ?? 5) : null, pieces: toPieces(pieces, language) } as const;
  try {
    if (kind === "questions") {
      const schema = questionsSchema.transform((reply) => ({ ...reply, questions: reply.questions.slice(0, request.count ?? 10).map((question) => toQuestion(subject, question)) }));
      return await withAi(session, { provider, useId, request, schema }, (transaction, reply, cents) => save(transaction, cents, reply.questions, null, reply.sources));
    }
    return await withAi(session, { provider, useId, request, schema: textSchema }, (transaction, reply, cents) => save(transaction, cents, null, reply.text, reply.sources));
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "PROVIDER_UNAVAILABLE") throw error;
    // The draft stays, and says that it failed.
    return asSignedIn(session, (transaction) => save(transaction, null, null, null, []));
  }
}

export const deleteDraft = (session: Session, id: string): Promise<void> =>
  asSignedIn(session, async (transaction) => void (await sql`select app.delete_draft(${id})`.execute(transaction)));

/** A question that was kept already is not kept again, so a repeat is safe. */
export const keepDraft = (session: Session, id: string, { questions }: z.infer<typeof keepDraftRequestSchema>): Promise<AiDraft> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.keep_draft(${id}, ${[...new Set(questions)]}::integer[])`.execute(transaction);
    return findDraft(transaction, id);
  });
