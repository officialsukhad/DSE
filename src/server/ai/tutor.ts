import "server-only";
import { sql, type Transaction } from "kysely";
import { z } from "zod";
import type {
  askTutorRequestSchema, askTutorResponseSchema, AssistantOptions, Conversation, conversationsQuerySchema, conversationsResponseSchema, rateMessageRequestSchema,
  startConversationRequestSchema, suggestedCardsResponseSchema, TutorMessage,
} from "../../contracts/assistant";
import type { Locale } from "../../i18n/locales";
import { withoutContactDetails } from "../community/words";
import type { PersonTables } from "../database/tables";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { holds, type Session } from "../identity/session";
import { aiProvider, askAi, requireAi, type AiProvider, type AiRequest, type Piece } from "./provider";
import { isAboutSafety, noSourceText, safetyText } from "./safety";

/**
 * The student's AI tutor. The database decides what is open, before anything is read and again before anything is kept.
 * The provider is asked in between, outside any transaction.
 */

type Database = Transaction<PersonTables>;
/** A piece as the database gives it, with where it is from. */
export type FoundPiece = { readonly title: { readonly en: string; readonly "zh-HK": string }; readonly text: string } & Record<string, unknown>;

// ---- What is on ----

interface StateRow {
  readonly isOn: boolean;
  readonly left: number;
  readonly until: Date;
  readonly isLimited: boolean;
  readonly isBusy: boolean;
  readonly isPaused: boolean;
}
type State = AssistantOptions["tutor"]["state"];

async function readOptions(transaction: Database, session: Session): Promise<AssistantOptions> {
  const provider = aiProvider();
  const read = async (kind: "tutor" | "draft", may: boolean) => {
    const { rows } = await sql<StateRow>`select * from app.ai_state(${kind}, ${provider?.mostCents ?? 0})`.execute(transaction);
    const { isOn, left, until, isLimited, isBusy, isPaused } = rows[0]!;
    const state: State = !provider || !isOn || !may ? "off" : isLimited ? "limitReached" : isBusy ? "busy" : "ready";
    return { state, left: state === "off" || isLimited ? 0 : left, resetsAt: state === "off" ? null : until.toISOString(), isPaused };
  };
  const tutor = await read("tutor", session.viewer.workspaces.includes("student"));
  const drafts = await read("draft", holds(session, "aiDraft.create"));
  return {
    tutor: { state: tutor.state, messagesLeft: tutor.left, resetsAt: tutor.resetsAt },
    drafts: { state: drafts.state, draftsLeft: drafts.left, resetsAt: drafts.resetsAt },
    isPausedForTest: tutor.isPaused,
    isSimulated: provider?.isSimulated ?? false,
  };
}
export const readAssistantOptions = (session: Session): Promise<AssistantOptions> => asSignedIn(session, (transaction) => readOptions(transaction, session));

// ---- Conversations ----

type ConversationRow = Omit<Conversation, "messages" | "updatedAt"> & { readonly updatedAt: Date };

export function listConversations(session: Session, { locale, cursor, limit }: z.infer<typeof conversationsQuerySchema>): Promise<z.infer<typeof conversationsResponseSchema>> {
  const cursors = pageCursors("aiConversations");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<ConversationRow>`
      select id, title ->> ${locale} as title, place, updated_at from app.my_conversations
      where ${after ? sql`(updated_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by updated_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ updatedAt, id }) => ({ value: updatedAt.getTime(), id }), (row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
  });
}

/** Titles of the sources in the language of the page. */
type RawMessage = TutorMessage extends infer Message ? (Message extends { from: "ai" } ? Omit<Message, "sources"> & { sources: RawSource[] } : Message) : never;
export type RawSource = AiDraftSource & { title: Record<Locale, string> };
type AiDraftSource = Omit<Extract<TutorMessage, { from: "ai" }>["sources"][number], "title">;
export const inLanguage = (sources: readonly RawSource[], locale: Locale) =>
  sources.map((source) => ({ ...source, title: source.title[locale] })) as Extract<TutorMessage, { from: "ai" }>["sources"];

async function readMessages(transaction: Database, conversationId: string, questionId: string | null, locale: Locale): Promise<TutorMessage[]> {
  const { rows } = await sql<{ messages: RawMessage[] }>`select app.show_messages(${conversationId}, ${questionId}) as messages`.execute(transaction);
  return rows[0]!.messages.map((message) => (message.from === "ai" ? { ...message, sources: inLanguage(message.sources, locale) } : message));
}

export async function ownLanguage(transaction: Database): Promise<Locale> {
  const { rows } = await sql<{ language: Locale }>`select app.own_language() as language`.execute(transaction);
  return rows[0]!.language;
}

async function findConversation(transaction: Database, id: string, locale: Locale): Promise<Conversation> {
  const { rows } = await sql<ConversationRow>`select id, title ->> ${locale} as title, place, updated_at from app.my_conversations where id = ${id}`.execute(transaction);
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  return { ...row, updatedAt: row.updatedAt.toISOString(), messages: await readMessages(transaction, id, null, locale) };
}
export const readConversation = (session: Session, id: string, locale: Locale): Promise<Conversation> =>
  asSignedIn(session, (transaction) => findConversation(transaction, id, locale));

/** The page makes the identifier, so a repeat gives the same conversation. */
export async function startConversation(session: Session, { id, place }: z.infer<typeof startConversationRequestSchema>): Promise<Conversation> {
  requireAi();
  return asSignedIn(session, async (transaction) => {
    await sql`select app.start_conversation(${id}, ${JSON.stringify(place)}::jsonb)`.execute(transaction);
    return findConversation(transaction, id, await ownLanguage(transaction));
  });
}

export const deleteConversation = (session: Session, id: string): Promise<void> =>
  asSignedIn(session, async (transaction) => void (await sql`select app.delete_conversation(${id})`.execute(transaction)));

export const rateAnswer = (session: Session, id: string, { rating }: z.infer<typeof rateMessageRequestSchema>): Promise<void> =>
  asSignedIn(session, async (transaction) => void (await sql`select app.rate_answer(${id}, ${rating})`.execute(transaction)));

// ---- Asking ----

/** What to look for in our lessons: words, and for Chinese each pair of characters, because it has no spaces. */
export function searchWords(typed: string): string[] {
  const text = typed.normalize("NFKC").toLowerCase();
  const words = (text.match(/[\p{Script=Latin}\d]{3,}/gu) ?? []).filter((word) => !common.has(word));
  const pairs = (text.match(/\p{Script=Han}{2,}/gu) ?? []).flatMap((run) => {
    const characters = [...run];
    return characters.slice(1).map((character, index) => characters[index]! + character);
  });
  return [...new Set([...words, ...pairs.filter((pair) => !common.has(pair))])].slice(0, 100);
}
const common = new Set(
  "the and for are was what why how who when where which this that with from can you does did about tell explain please help 什麼 甚麼 為什 為甚 怎麼 怎樣 如何 可以 解釋 請問 這個 點解 點樣 幫我".split(" "),
);

/** What a provider gets of each piece: its number and text, and never an identifier of ours. */
export const toPieces = (found: readonly FoundPiece[], language: Locale): Piece[] => found.map(({ title, text }, index) => ({ number: index + 1, title: title[language], text }));

/** Unknown fields, such as a command, are dropped. A source is only a number of a piece that we sent. */
const answerSchema = z.object({ outcome: z.enum(["answered", "noSource", "declined", "safety"]), text: z.string().trim().min(1).max(20_000), sources: z.array(z.int()).max(100).default([]) });

/** The pieces that were really used, each place once. */
export function usedPieces(numbers: readonly number[], pieces: readonly FoundPiece[], most: number): unknown[] {
  const places = new Map<string, unknown>();
  for (const number of numbers) {
    const piece = pieces[number - 1];
    if (!piece) continue;
    const place = Object.fromEntries(Object.entries(piece).filter(([name]) => name !== "text"));
    places.set(JSON.stringify([place.lessonId, place.documentId, place.atSeconds]), place);
  }
  return [...places.values()].slice(0, most);
}

/** Asks, then keeps the result in a new transaction. Whatever goes wrong gives the reserved request back. */
export async function withAi<Reply, Result>(
  session: Session,
  { provider, useId, request, schema }: { readonly provider: AiProvider; readonly useId: string; readonly request: AiRequest; readonly schema: z.ZodType<Reply> },
  keep: (transaction: Database, reply: Reply, cents: number) => Promise<Result>,
): Promise<Result> {
  const end = (state: "failed" | "dropped", cents: number | null) =>
    asSignedIn(session, async (transaction) => void (await sql`select app.end_ai_use(${useId}, ${state}, ${cents})`.execute(transaction)));
  let answer;
  try {
    answer = await askAi(provider, request, schema);
  } catch (error) {
    await end("failed", null);
    throw error;
  }
  const { reply, cents } = answer;
  try {
    return await asSignedIn(session, (transaction) => keep(transaction, reply, cents));
  } catch (error) {
    await end("dropped", cents);
    throw error;
  }
}

export async function askTutor(session: Session, conversationId: string, { id, text: typed, style, language }: z.infer<typeof askTutorRequestSchema>): Promise<z.infer<typeof askTutorResponseSchema>> {
  const provider = requireAi();
  const locale = language === "en" ? "en" : "zh-HK";
  const text = withoutContactDetails(typed);
  const isUrgent = isAboutSafety(text);
  const begun = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ begun: { answered: true } | { answered: false; useId?: string; title: Record<Locale, string>; about: string | null; pieces: FoundPiece[] } }>`
      select app.begin_answer(${conversationId}, ${id}, ${text}, ${searchWords(text)}::text[], ${isUrgent}, ${provider.mostCents}) as begun
    `.execute(transaction);
    return rows[0]!.begun;
  });

  const keep = (transaction: Database, useId: string | null, cents: number, outcome: string, answer: string, sources: unknown[]) =>
    sql`select app.keep_answer(${conversationId}, ${id}, ${text}, ${useId}, ${cents}, ${outcome}, ${answer}, ${JSON.stringify(sources)}::jsonb, ${noSourceText(language)})`.execute(transaction);
  const finish = async (transaction: Database) => ({
    messages: (await readMessages(transaction, conversationId, id, locale)) as [TutorMessage, TutorMessage],
    options: await readOptions(transaction, session),
  });

  if (begun.answered) return asSignedIn(session, finish);
  if (isUrgent || begun.useId === undefined) {
    return asSignedIn(session, async (transaction) => {
      await keep(transaction, null, 0, "safety", safetyText(language), []);
      return finish(transaction);
    });
  }
  const { useId, title, about, pieces } = begun;
  const request: AiRequest = { task: "answer", question: text, style, language, place: title[locale], about, pieces: toPieces(pieces, locale) };
  return withAi(session, { provider, useId, request, schema: answerSchema }, async (transaction, { outcome, text: answer, sources }, cents) => {
    await keep(transaction, useId, cents, outcome, outcome === "safety" ? safetyText(language) : answer, usedPieces(sources, pieces, 8));
    return finish(transaction);
  });
}

const cardsSchema = z.object({ items: z.array(z.object({ front: z.string().trim().min(1).max(500), back: z.string().trim().min(1).max(500) })).max(10) });

/** Suggestions from one answer. Nothing is saved. */
export async function suggestCards(session: Session, messageId: string): Promise<z.infer<typeof suggestedCardsResponseSchema>> {
  const provider = requireAi();
  const { useId, text } = await asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ begun: { useId: string; text: string } }>`select app.begin_cards(${messageId}, ${provider.mostCents}) as begun`.execute(transaction);
    return rows[0]!.begun;
  });
  return withAi(session, { provider, useId, request: { task: "cards", text }, schema: cardsSchema }, async (transaction, { items }, cents) => {
    await sql`select app.end_ai_use(${useId}, 'done', ${cents})`.execute(transaction);
    return { items };
  });
}
