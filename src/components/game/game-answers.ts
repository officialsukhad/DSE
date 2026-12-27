import { savedAnswerSchema, type Answer } from "../../contracts/assessment";
import { gameAttemptSchema, type GameAttempt } from "../../contracts/daily-game";
import type { Locale } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";
import { callApi } from "../identity/api-client";
import { keeperOf, type AnswerKeeper, type Send } from "../learning/answer-keeper";

export const gamePath = (id: string): `/${string}` => `/game-attempts/${encodeURIComponent(id)}`;

const isBlank = (answer: Answer | null) => (answer?.kind === "choice" && answer.optionIds.length === 0) || (answer?.kind === "number" && answer.typed === "");
/** The game has no "no answer": one that was taken back is sent as an empty one of its kind, and read as none. */
const withoutBlanks = ({ questions }: GameAttempt) => ({
  questions: questions.map(({ question }) => ({ ...question, parts: question.parts.map((part) => (isBlank(part.answer) ? { ...part, answer: null } : part)) })),
});

/** Saves the answers of a game in the same way as those of a test: in order, again after a lost connection, and never silently over others. */
export function gameKeeper(game: GameAttempt, locale: Locale): AnswerKeeper {
  const isChoice = new Set(game.questions.flatMap(({ question }) => question.parts.filter(({ part }) => part.kind === "choice").map(({ part }) => part.id)));
  const send: Send = ({ attemptId, partId, body: { revision, answer } }) =>
    callApi({
      method: "PUT",
      path: `${gamePath(attemptId)}/answers/${encodeURIComponent(partId)}`,
      body: { revision, answer: answer ?? (isChoice.has(partId) ? { kind: "choice", optionIds: [] } : { kind: "number", typed: "" }) },
      reply: savedAnswerSchema,
    });
  return keeperOf(
    game.id,
    async ({ attemptId, partId }) => {
      const found = await callApi({ method: "GET", path: withQuery(gamePath(attemptId), { locale }), reply: gameAttemptSchema });
      if (!found.ok) return found.failure.code === "CONFLICT" || found.failure.code === "NOT_FOUND" ? null : found.failure;
      return withoutBlanks(found.data).questions.flatMap(({ parts }) => parts).find(({ part }) => part.id === partId) ?? null;
    },
    send,
  );
}

export const takeGame = (keeper: AnswerKeeper, game: GameAttempt) => keeper.take(withoutBlanks(game));
