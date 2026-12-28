import type { BrowserContext } from "@playwright/test";
import { localeQuerySchema } from "../../src/contracts/catalogue";
import { savedAnswerSchema } from "../../src/contracts/assessment";
import {
  dailyGameSchema,
  gameAttemptSchema,
  gameHintResponseSchema,
  gameHistoryQuerySchema,
  gameHistoryResponseSchema,
  gameResultSchema,
  saveGameAnswerRequestSchema,
  startGameRequestSchema,
  type DailyGame,
  type GameAttempt,
  type GameResult,
} from "../../src/contracts/daily-game";
import { exampleDailyGame, exampleGame, exampleGameResult } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";
import { SupportServer } from "./support-server";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** The example has one question five times, with a written part. A game has one part for each, with an id of its own. */
const madeGame = (): GameAttempt => {
  const game = structuredClone(exampleGame);
  game.questions.forEach(({ question }, index) => {
    const found = question.parts[index === 1 ? 1 : 0]!;
    question.parts = [{ ...found, part: { ...found.part, id: uuid(9100 + index) } }];
  });
  return game;
};

/** The daily game of one student, for one subject and today. */
export class GameServer extends SupportServer {
  today: DailyGame = structuredClone(exampleDailyGame);
  game: GameAttempt = madeGame();
  gameResult: GameResult = structuredClone(exampleGameResult);
  isGameOver = false;
  hints: string[] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    const open = (context: BrowserContext, id: string | undefined) => {
      this.learner(context, false);
      if (id !== this.game.id || this.today.items[0]?.attemptId !== id) throw new Refusal("NOT_FOUND");
      if (this.isGameOver) throw new Refusal("CONFLICT");
      return this.game;
    };
    this.on("GET /daily-game", ({ context }) => {
      this.learner(context, false);
      return ok(dailyGameSchema, this.today);
    });
    this.on("POST /game-attempts", ({ context, request }) => {
      this.learner(context, false);
      const { subject } = read(startGameRequestSchema, this.body(request));
      const item = this.today.items.find((one) => one.subject === subject);
      if (!item || item.state === "noSet") throw new Refusal("ACTION_FORBIDDEN");
      Object.assign(item, { state: "open", attemptId: this.game.id });
      return ok(gameAttemptSchema, this.game, 201);
    });
    this.on("GET /game-attempts", ({ context, query }) => {
      this.learner(context, false);
      read(gameHistoryQuerySchema, query);
      const { attemptId, subject, subjectName, day, marks, outOf } = this.gameResult;
      return ok(gameHistoryResponseSchema, { items: this.isGameOver ? [{ attemptId, subject, subjectName, day, marks, outOf }] : [], nextCursor: null });
    });
    this.on("GET /game-attempts/*", ({ context, parts: [id] }) => ok(gameAttemptSchema, open(context, id)));
    this.on("PUT /game-attempts/*/answers/*", ({ context, request, parts: [id, partId] }) => {
      const found = open(context, id)
        .questions.flatMap(({ question }) => question.parts)
        .find(({ part }) => part.id === partId);
      if (!found) throw new Refusal("NOT_FOUND");
      const { revision, answer } = read(saveGameAnswerRequestSchema, this.body(request));
      if (revision !== found.revision) throw new Refusal("CONFLICT");
      if (answer.kind === "number" && answer.typed && !/^[\d.,]+$/.test(answer.typed)) throw new Refusal("VALIDATION_FAILED", [{ path: "answer.typed", code: "INVALID_FORMAT" }]);
      Object.assign(found, { answer, revision: revision + 1 });
      const { isFlagged } = found;
      return ok(savedAnswerSchema, { partId: partId!, answer, isFlagged, revision: revision + 1, savedAt: this.game.now });
    });
    this.on("POST /game-attempts/*/questions/*/hint", ({ context, query, parts: [id, questionId] }) => {
      read(localeQuerySchema, query);
      const found = open(context, id).questions.find(({ question }) => question.id === questionId);
      if (!found?.hasHint) throw new Refusal("NOT_FOUND");
      this.hints.push(questionId!);
      found.hint = "Draw it first.";
      return ok(gameHintResponseSchema, { hint: found.hint });
    });
    this.on("POST /game-attempts/*/finish", ({ context, query, parts: [id] }) => {
      read(localeQuerySchema, query);
      open(context, id);
      this.endGame();
      return ok(gameResultSchema, this.gameResult);
    });
    this.on("GET /game-attempts/*/result", ({ context, parts: [id] }) => {
      this.learner(context, false);
      if (id !== this.game.id) throw new Refusal("NOT_FOUND");
      if (!this.isGameOver) throw new Refusal("CONFLICT");
      return ok(gameResultSchema, this.gameResult);
    });
  }

  /** Finished by the student, or by the server at midnight. */
  endGame(endedByMidnight = false) {
    this.isGameOver = true;
    Object.assign(this.gameResult, { endedByMidnight, hintsUsed: this.hints.length });
    Object.assign(this.today.items[0]!, { state: "done", attemptId: this.game.id });
  }
}
