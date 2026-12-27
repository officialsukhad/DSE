import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { z } from "zod";
import type { SavedAnswer } from "../../contracts/assessment";
import type {
  DailyGame, decideQuestionsRequestSchema, GameAttempt, gameHistoryQuerySchema, gameHistoryResponseSchema, GameQuestion, GameQuestionContent, gameQuestionsQuerySchema, gameQuestionsResponseSchema, GameResult,
  GameSet, gameSetsQuerySchema, gameSetsResponseSchema, offerQuestionsRequestSchema, saveGameAnswerRequestSchema, saveGameSetRequestSchema, saveHintRequestSchema,
} from "../../contracts/daily-game";
import type { Locale } from "../../i18n/locales";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";
import type { Transaction } from "kysely";

/** The daily game. It is an attempt like that of a test, and the database keeps the two apart. */

/** What midnight ended is finished and saved first, in a transaction of its own, because the request after it may be refused. */
const endGames = (session: Session): Promise<unknown> => asSignedIn(session, (transaction) => sql`select app.end_games()`.execute(transaction));

/** One value from one function of the database. */
async function ask<Value>(transaction: Transaction<PersonTables>, call: ReturnType<typeof sql<{ value: Value }>>): Promise<Value> {
  const { rows } = await call.execute(transaction);
  return rows[0]!.value;
}

// ---- The student ----

export async function readDailyGame(session: Session, locale: Locale): Promise<DailyGame> {
  await endGames(session);
  return asSignedIn(session, (transaction) => ask(transaction, sql<{ value: DailyGame }>`select app.show_daily_game(${locale}) as value`));
}

const readPaper = (transaction: Transaction<PersonTables>, id: string, locale: Locale) =>
  ask(transaction, sql<{ value: GameAttempt }>`select app.game_paper(${id}, ${locale}) as value`);
const readFinished = (transaction: Transaction<PersonTables>, id: string, locale: Locale) =>
  ask(transaction, sql<{ value: GameResult }>`select app.game_result(${id}, ${locale}) as value`);

/** The same subject and day give the same game, so a repeat needs no key. One that was finished is a `CONFLICT`. */
export async function startGame(session: Session, subject: string, locale: Locale): Promise<GameAttempt> {
  await endGames(session);
  return asSignedIn(session, async (transaction) => readPaper(transaction, await ask(transaction, sql<{ value: string }>`select app.start_game(${subject}) as value`), locale));
}

export async function readGame(session: Session, id: string, locale: Locale): Promise<GameAttempt> {
  await endGames(session);
  return asSignedIn(session, (transaction) => readPaper(transaction, id, locale));
}

export async function saveGameAnswer(session: Session, id: string, partId: string, { revision, answer }: z.infer<typeof saveGameAnswerRequestSchema>): Promise<SavedAnswer> {
  await endGames(session);
  return asSignedIn(session, (transaction) => ask(transaction, sql<{ value: SavedAnswer }>`select app.save_game_answer(${id}, ${partId}, ${revision}, ${JSON.stringify(answer)}::jsonb) as value`));
}

export async function openHint(session: Session, id: string, questionId: string, locale: Locale): Promise<{ hint: string }> {
  await endGames(session);
  return asSignedIn(session, (transaction) => ask(transaction, sql<{ value: { hint: string } }>`select jsonb_build_object('hint', app.open_game_hint(${id}, ${questionId}, ${locale})) as value`));
}

export const finishGame = (session: Session, id: string, locale: Locale): Promise<GameResult> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.finish_game(${id})`.execute(transaction);
    return readFinished(transaction, id, locale);
  });

export async function readGameResult(session: Session, id: string, locale: Locale): Promise<GameResult> {
  await endGames(session);
  return asSignedIn(session, (transaction) => readFinished(transaction, id, locale));
}

/** Finished ones, newest first, also of a subject whose access ended. */
export async function listGames(session: Session, { locale, subject, cursor, limit }: z.infer<typeof gameHistoryQuerySchema>): Promise<z.infer<typeof gameHistoryResponseSchema>> {
  const cursors = pageCursors("games", subject);
  const after = cursors.read(cursor);
  await endGames(session);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ id: string; subject: string; name: string; day: string; submittedAt: Date; marks: number; outOf: number }>`
      select id, subject, ${locale === "en" ? sql`name_en` : sql`name_zh`} as name, day, submitted_at, marks::float8 as marks, out_of from app.my_games
      where ${subject ? sql`subject = ${subject}` : sql`true`} and ${after ? sql`(submitted_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by submitted_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ submittedAt, id }) => ({ value: submittedAt.getTime(), id }), (row) => ({
      attemptId: row.id, subject: row.subject, subjectName: row.name, day: row.day, marks: row.marks, outOf: row.outOf,
    }));
  });
}

// ---- Editors ----

type QuestionRow = Pick<GameQuestion, "id" | "version" | "number" | "authorName" | "state" | "hint" | "isBilingual" | "usedOn" | "isInTest" | "canDecide"> &
  Omit<GameQuestion["question"], "id" | "excerpt"> & { readonly questionId: string; readonly offeredAt: Date; readonly en: string | null; readonly zh: string | null };
const toQuestion = (row: QuestionRow): GameQuestion => ({
  id: row.id, version: row.version,
  question: { id: row.questionId, subject: row.subject, topic: row.topic, difficulty: row.difficulty, kinds: row.kinds, marks: row.marks, excerpt: { en: row.en, "zh-HK": row.zh } },
  number: row.number, authorName: row.authorName, state: row.state, hint: row.hint, isBilingual: row.isBilingual, usedOn: row.usedOn, isInTest: row.isInTest, canDecide: row.canDecide,
});

/** The last offered first. A tutor sees only their own. */
export function listGameQuestions(session: Session, { subject, state, importId, cursor, limit }: z.infer<typeof gameQuestionsQuerySchema>): Promise<z.infer<typeof gameQuestionsResponseSchema>> {
  const cursors = pageCursors("gameQuestions", subject, state, importId);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<QuestionRow>`
      select * from app.managed_game_questions
      where ${subject ? sql`subject = ${subject}` : sql`true`} and ${state ? sql`state = ${state}` : sql`true`} and ${importId ? sql`import_id = ${importId}` : sql`true`}
        and ${after ? sql`(offered_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by offered_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ offeredAt, id }) => ({ value: offeredAt.getTime(), id }), toQuestion);
  });
}

export const readGameQuestion = (session: Session, id: string): Promise<GameQuestionContent> =>
  asSignedIn(session, async (transaction) => {
    const content = await ask(transaction, sql<{ value: GameQuestionContent["content"] | null }>`select app.game_question_content(${id}) as value`);
    if (!content) throw new ApiError("NOT_FOUND");
    return { content };
  });

export const offerQuestions = (session: Session, body: z.infer<typeof offerQuestionsRequestSchema>, key: string): Promise<void> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "gameQuestions.offer", key, body }, async () => {
      const [questions, importId] = body.from === "questions" ? [body.questionIds, null] : [null, body.importId];
      await sql`select app.offer_questions(${questions}::uuid[], ${importId}, ${requestId()})`.execute(transaction);
      return randomUUID();
    });
  });

export const saveHint = (session: Session, id: string, { version, hint }: z.infer<typeof saveHintRequestSchema>): Promise<GameQuestion> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_game_hint(${id}, ${version}, ${JSON.stringify(hint)}::jsonb)`.execute(transaction);
    const { rows } = await sql<QuestionRow>`select * from app.managed_game_questions where id = ${id}`.execute(transaction);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    return toQuestion(rows[0]);
  });

export const decideQuestions = (session: Session, body: z.infer<typeof decideQuestionsRequestSchema>, key: string): Promise<void> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "gameQuestions.decide", key, body }, async () => {
      await sql`select app.decide_questions(${body.action}, ${JSON.stringify(body.items)}::jsonb, ${body.note}, ${requestId()})`.execute(transaction);
      return randomUUID();
    });
  });

/** At most 62 days. */
export function listGameSets(session: Session, { subject, from, to }: z.infer<typeof gameSetsQuerySchema>): Promise<z.infer<typeof gameSetsResponseSchema>> {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days < 0 || days > 61) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "to", code: "INVALID_FORMAT" }] });
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ items: GameSet[] | null; daysLeft: number; reserveLeft: number }>`
      select app.show_game_sets(${subject}, ${from}, ${to}) as items, days_left, reserve_left from app.game_supply(${subject})
    `.execute(transaction);
    const { items, daysLeft, reserveLeft } = rows[0]!;
    return { items: items ?? [], daysLeft, reserveLeft };
  });
}

export const saveGameSet = (session: Session, subject: string, day: string, { version, size, questionIds }: z.infer<typeof saveGameSetRequestSchema>): Promise<GameSet> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_game_set(${subject}, ${day}, ${version}, ${size}, ${questionIds}::uuid[])`.execute(transaction);
    return (await ask(transaction, sql<{ value: GameSet[] }>`select app.show_game_sets(${subject}, ${day}, ${day}) as value`))[0]!;
  });
