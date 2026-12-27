import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { answerSchema, bankQuestionSummarySchema, paperQuestionSchema, questionContentSchema, resultSchema, totalMarksSchema } from "./assessment";
import { localeQuerySchema, subjectKeySchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { daySchema } from "./learning";
import { numberSchema, versionSchema } from "./materials";

/** The daily game of S10. One set for each subject and Hong Kong day. The rules are in docs/contracts/s08-s13-operations.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();

export const gameSizes = [5, 6] as const;
/** A question in the game has one part that the server marks. A set has at least this many topics, which the import calls `domain`. */
export const minimumGameTopics = 2;

// ---- The student ----

/** `ready` can be started, and `noSet` means that staff have not approved enough questions for today. */
export const gameStates = ["ready", "open", "done", "noSet"] as const;
/** `GET /daily-game?locale=`. Only subjects whose game the student has bought. An empty list says where to get it. */
export const dailyGameSchema = z.strictObject({
  day: daySchema,
  now: moment,
  /** Midnight in Hong Kong. */
  closesAt: moment,
  items: z.array(
    z.strictObject({
      subject: subjectKeySchema,
      subjectName: text,
      state: z.enum(gameStates),
      questions: z.literal(gameSizes).nullable(),
      attemptId: id.nullable(),
      /** Days in a row with a finished game, for this student only. Yesterday still counts while today is not played. */
      streakDays: count,
      bestStreakDays: count,
    }),
  ).max(30),
});
export type DailyGame = z.infer<typeof dailyGameSchema>;

/** `POST /game-attempts?locale=`. A second one for the same subject and day gives the first one back. */
export const startGameRequestSchema = z.strictObject({ subject: subjectKeySchema });
/** `GET /game-attempts/{id}?locale=`, while it is open. Nothing about a right answer is in it. */
export const gameAttemptSchema = z.strictObject({
  id,
  subject: subjectKeySchema,
  subjectName: text,
  day: daySchema,
  now: moment,
  closesAt: moment,
  questions: z.array(z.strictObject({ question: paperQuestionSchema, topic: text, hasHint: z.boolean(), hint: text.nullable() })).min(5).max(6),
});
export type GameAttempt = z.infer<typeof gameAttemptSchema>;
/** `PUT /game-attempts/{id}/answers/{partId}`. The reply is `savedAnswerSchema`. After midnight it is `CONFLICT`. */
export const saveGameAnswerRequestSchema = z.strictObject({ revision: count, answer: answerSchema });
/** `POST /game-attempts/{id}/questions/{questionId}/hint`. The result says that it was used. It costs no marks. */
export const gameHintResponseSchema = z.strictObject({ hint: text });
/** `POST /game-attempts/{id}/finish` and `GET /game-attempts/{id}/result?locale=`. At midnight the server finishes it with the answers it has. */
export const gameResultSchema = z.strictObject({
  attemptId: id,
  subject: subjectKeySchema,
  subjectName: text,
  day: daySchema,
  finishedAt: moment,
  endedByMidnight: z.boolean(),
  marks: totalMarksSchema,
  outOf: totalMarksSchema,
  questions: resultSchema.shape.questions,
  hintsUsed: count,
  streakDays: count,
});
export type GameResult = z.infer<typeof gameResultSchema>;
/** `GET /game-attempts?locale=&subject=`, newest first. Finished ones only. */
export const gameHistoryQuerySchema = pageQuerySchema.extend({ ...localeQuerySchema.shape, subject: subjectKeySchema.optional() });
export const gameHistoryResponseSchema = pageSchema(gameResultSchema.pick({ attemptId: true, subject: true, subjectName: true, day: true, marks: true, outOf: true }));

// ---- Editors ----

/** `GET /game-questions`. Finished bank questions that were offered for the game, from every tutor. */
export const gameQuestionStates = ["waiting", "approved", "reserve", "refused", "withdrawn"] as const;
export const gameQuestionSchema = z.strictObject({
  id,
  version: versionSchema,
  question: bankQuestionSummarySchema.pick({ id: true, subject: true, topic: true, difficulty: true, kinds: true, marks: true, excerpt: true }),
  number: numberSchema,
  authorName: text,
  state: z.enum(gameQuestionStates),
  hint: z.strictObject({ en: z.string().max(500).nullable(), "zh-HK": z.string().max(500).nullable() }),
  /** Both languages are complete. Only then can it be approved. */
  isBilingual: z.boolean(),
  usedOn: daySchema.nullable(),
  /** A test names it, so a result of the game would give away its answer. It cannot be offered or approved. */
  isInTest: z.boolean(),
  /** False for one's own question. */
  canDecide: z.boolean(),
});
export type GameQuestion = z.infer<typeof gameQuestionSchema>;
export const gameQuestionsQuerySchema = pageQuerySchema.extend({ subject: subjectKeySchema.optional(), state: z.enum(gameQuestionStates).optional(), importId: id.optional() });
export const gameQuestionsResponseSchema = pageSchema(gameQuestionSchema);
/** `GET /game-questions/{id}`. The whole version that was offered, with its answers, for whoever offered it and whoever approves it. */
export const gameQuestionContentSchema = z.strictObject({ content: questionContentSchema });
export type GameQuestionContent = z.infer<typeof gameQuestionContentSchema>;
/** `POST /game-questions`. Offers finished questions of one's own, or everything from one import. All or none. */
export const offerQuestionsRequestSchema = z.discriminatedUnion("from", [
  z.strictObject({ from: z.literal("questions"), questionIds: z.array(id).min(1).max(100) }),
  z.strictObject({ from: z.literal("import"), importId: id }),
]);
/** `PUT /game-questions/{id}/hint` */
export const saveHintRequestSchema = gameQuestionSchema.pick({ version: true, hint: true });
/** `POST /game-questions/decisions`. All or none. `withdraw` also takes it out of future sets, and never out of one that was opened. */
export const decideQuestionsRequestSchema = z.strictObject({
  action: z.enum(["approve", "reserve", "refuse", "withdraw"]),
  items: z.array(z.strictObject({ id, version: versionSchema })).min(1).max(100),
  note: messageSchema(1000).nullable(),
});

export const gameSetStates = ["empty", "short", "ready", "fixed"] as const;
/** `GET /game-sets?subject=&from=&to=`. At most 62 days. `short` lacks questions or topics, and `fixed` has begun. */
export const gameSetsQuerySchema = z.object({ subject: subjectKeySchema, from: daySchema, to: daySchema });
export const gameSetSchema = z.strictObject({
  subject: subjectKeySchema,
  day: daySchema,
  version: count,
  state: z.enum(gameSetStates),
  size: z.literal(gameSizes),
  /** Chosen by an editor. While it is empty, the server chooses at the start of the day, in the same way for everyone. */
  questions: z.array(z.strictObject({ id, topic: text, excerpt: text, isReserve: z.boolean() })).max(6),
  players: count,
});
export type GameSet = z.infer<typeof gameSetSchema>;
export const gameSetsResponseSchema = z.strictObject({
  items: z.array(gameSetSchema).max(62),
  /** Whole days that the approved questions still last, without using one twice. */
  daysLeft: count,
  reserveLeft: count,
});
/** `PUT /game-sets/{subject}/{day}`. Only before the day begins. */
export const saveGameSetRequestSchema = z.strictObject({ version: count, size: z.literal(gameSizes), questionIds: z.array(id).max(6) });
