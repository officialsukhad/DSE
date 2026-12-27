import {
  decideQuestionsRequestSchema,
  gameQuestionContentSchema,
  gameQuestionsQuerySchema,
  gameQuestionsResponseSchema,
  gameQuestionSchema,
  gameSetSchema,
  gameSetsQuerySchema,
  gameSetsResponseSchema,
  offerQuestionsRequestSchema,
  saveGameSetRequestSchema,
  saveHintRequestSchema,
  type GameQuestion,
  type GameSet,
} from "../../src/contracts/daily-game";
import { hongKongToday } from "../../src/components/learning/time";
import { addDays } from "../../src/components/planning/days";
import { exampleQuestion } from "../../tests/support/learning-examples";
import { exampleGameQuestion } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { ModerationServer } from "./moderation-server";
import { ok, read } from "./site-server";

/** The game's questions and days. Six approved questions of two topics, and one that waits. */
export class StaffGameServer extends ModerationServer {
  gameQuestions: GameQuestion[] = [
    structuredClone(exampleGameQuestion),
    ...Array.from({ length: 6 }, (_, index): GameQuestion => ({
      ...structuredClone(exampleGameQuestion),
      id: `00000000-0000-4000-8000-${String(9300 + index).padStart(12, "0")}`,
      state: "approved",
      question: { ...exampleGameQuestion.question, topic: index % 2 ? "Geometry" : "Algebra", excerpt: { en: `Approved question ${index + 1}`, "zh-HK": `已批准題目${index + 1}` } },
    })),
  ];
  gameSets: GameSet[] = [];
  /** What was offered, by the way it was offered. */
  offers: unknown[] = [];

  constructor(identity: IdentityServer) {
    super(identity);
    this.on("GET /game-questions", ({ context, query }) => {
      this.staff(context, "game.edit", "game.approve");
      const { subject, state } = read(gameQuestionsQuerySchema, query);
      return ok(gameQuestionsResponseSchema, { items: this.gameQuestions.filter((one) => (!subject || one.question.subject === subject) && (!state || one.state === state)), nextCursor: null });
    });
    this.on("POST /game-questions", ({ context, request }) => {
      this.staff(context, "game.edit");
      this.offers.push(read(offerQuestionsRequestSchema, this.body(request)));
      return { status: 204 };
    });
    this.on("GET /game-questions/*", ({ context, parts: [id] }) => {
      this.staff(context, "game.edit", "game.approve");
      if (!this.gameQuestions.some((one) => one.id === id)) throw new Refusal("NOT_FOUND");
      return ok(gameQuestionContentSchema, { content: exampleQuestion.content });
    });
    this.on("PUT /game-questions/*/hint", ({ context, request, parts: [id] }) => {
      this.staff(context, "game.edit");
      const { version, hint } = read(saveHintRequestSchema, this.body(request));
      const found = this.gameQuestions.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      if (found.version !== version) throw new Refusal("CONFLICT");
      return ok(gameQuestionSchema, Object.assign(found, { version: version + 1, hint }));
    });
    this.on("POST /game-questions/decisions", ({ context, request }) => {
      this.staff(context, "game.approve");
      const { action, items } = read(decideQuestionsRequestSchema, this.body(request));
      const found = items.map(({ id, version }) => {
        const one = this.gameQuestions.find((other) => other.id === id);
        if (!one) throw new Refusal("NOT_FOUND");
        if (one.version !== version) throw new Refusal("CONFLICT");
        if (!one.canDecide || (action === "approve" && (one.isInTest || !one.isBilingual))) throw new Refusal("ACTION_FORBIDDEN");
        return one;
      });
      const state = ({ approve: "approved", reserve: "reserve", refuse: "refused", withdraw: "withdrawn" } as const)[action];
      for (const one of found) Object.assign(one, { state, version: one.version + 1 });
      return { status: 204 };
    });
    this.on("GET /game-sets", ({ context, query }) => {
      this.staff(context, "game.edit");
      const { subject, from, to } = read(gameSetsQuerySchema, query);
      const items: GameSet[] = [];
      for (let day = from; day <= to; day = addDays(day, 1)) {
        const state = day <= hongKongToday() ? "fixed" : "empty";
        items.push(this.gameSets.find((set) => set.day === day && set.subject === subject) ?? { subject, day, version: 0, state, size: 5, questions: [], players: 0 });
      }
      return ok(gameSetsResponseSchema, { items, daysLeft: 1, reserveLeft: 0 });
    });
    this.on("PUT /game-sets/*/*", ({ context, request, parts: [subject, day] }) => {
      this.staff(context, "game.edit");
      const { version, size, questionIds } = read(saveGameSetRequestSchema, this.body(request));
      if (day! <= hongKongToday()) throw new Refusal("ACTION_FORBIDDEN");
      const old = this.gameSets.find((set) => set.day === day && set.subject === subject);
      if ((old?.version ?? 0) !== version) throw new Refusal("CONFLICT");
      const questions = questionIds.map((id) => {
        const { question } = this.gameQuestions.find((one) => one.id === id)!;
        return { id, topic: question.topic, excerpt: question.excerpt.en!, isReserve: false };
      });
      const saved = { subject, day, version: version + 1, size, questions, players: 0, state: questions.length === size ? "ready" : questions.length ? "short" : "empty" } as GameSet;
      this.gameSets = [...this.gameSets.filter((set) => set !== old), saved];
      return ok(gameSetSchema, saved);
    });
  }
}
