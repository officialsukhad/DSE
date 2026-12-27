import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { questionContentSchema } from "./assessment";
import { lineSchema, localeQuerySchema, subjectKeySchema } from "./catalogue";
import { centsSchema, messageSchema } from "./commerce";
import { versionSchema } from "./materials";

/**
 * The AI tutor, drafts for teachers, and the help chat. All AI is off until the client has chosen a provider and the
 * privacy work is done (decision 17). The help chat needs no AI. The rules are in docs/contracts/s08-s13-operations.md.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();

/** `off` is the owner's choice, `busy` a provider that fails, and `limitReached` this person's or the site's limit. */
export const aiStates = ["off", "ready", "busy", "limitReached"] as const;
/** `GET /assistant-options`. The launcher, the menu and every AI page follow it. */
export const assistantOptionsSchema = z.strictObject({
  tutor: z.strictObject({ state: z.enum(aiStates), messagesLeft: count, resetsAt: moment.nullable() }),
  drafts: z.strictObject({ state: z.enum(aiStates), draftsLeft: count, resetsAt: moment.nullable() }),
  /** True while the student has an open test or game. The AI tutor then answers nothing, on any page or device. */
  isPausedForTest: z.boolean(),
  /** True for the stand-in. The page then says that the answers are made up. */
  isSimulated: z.boolean(),
});
export type AssistantOptions = z.infer<typeof assistantOptionsSchema>;

// ---- The student's AI tutor ----

export const tutorStyles = ["explain", "simpler", "hints", "example", "summary", "essayAdvice"] as const;
export const tutorLanguages = ["en", "zh-HK", "cantonese"] as const;
/** What the student was looking at. The server checks access before it reads anything. */
export const tutorPlaceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("subject"), subject: subjectKeySchema }),
  z.strictObject({ kind: z.literal("lesson"), courseId: id, lessonId: id, atSeconds: count.nullable() }),
  z.strictObject({ kind: z.literal("document"), documentId: id, page: z.int().positive().nullable() }),
  z.strictObject({ kind: z.literal("mistake"), mistakeId: id }),
]);
/** Where an answer comes from. Each was open to the student when it was written, and is checked again when it is opened. */
export const citationSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("lesson"), courseId: id, lessonId: id, title: text, atSeconds: count.nullable(), canOpen: z.boolean() }),
  z.strictObject({ kind: z.literal("document"), documentId: id, title: text, page: z.int().positive().nullable(), canOpen: z.boolean() }),
]);
export type Citation = z.infer<typeof citationSchema>;
/**
 * `answered` has sources, and `noSource` says that our material does not cover it and offers a person.
 * `declined` is a request it does not help with, and `safety` shows where to find help from a person at once.
 */
export const answerOutcomes = ["answered", "noSource", "declined", "safety"] as const;
export const tutorMessageSchema = z.discriminatedUnion("from", [
  z.strictObject({ from: z.literal("student"), id, at: moment, text }),
  z.strictObject({ from: z.literal("ai"), id, at: moment, text, outcome: z.enum(answerOutcomes), sources: z.array(citationSchema).max(8), rating: z.enum(["helpful", "wrong"]).nullable() }),
]);
export type TutorMessage = z.infer<typeof tutorMessageSchema>;
export const conversationSummarySchema = z.strictObject({ id, title: text, place: tutorPlaceSchema, updatedAt: moment });
/** `GET /ai-conversations?locale=`, newest first, and `DELETE /ai-conversations/{id}`. */
export const conversationsResponseSchema = pageSchema(conversationSummarySchema);
/** `GET /ai-conversations/{id}?locale=`. The last 100 messages, oldest first. */
export const conversationSchema = conversationSummarySchema.extend({ messages: z.array(tutorMessageSchema).max(100) });
export type Conversation = z.infer<typeof conversationSchema>;
export const conversationsQuerySchema = pageQuerySchema.extend(localeQuerySchema.shape);
/** `POST /ai-conversations`. The page makes the identifier. */
export const startConversationRequestSchema = z.strictObject({ id, place: tutorPlaceSchema });
/** `POST /ai-conversations/{id}/messages`. The reply has both messages, or fails and keeps neither. A failed answer uses up no message. */
export const askTutorRequestSchema = z.strictObject({ id, text: messageSchema(2000), style: z.enum(tutorStyles), language: z.enum(tutorLanguages) });
export const askTutorResponseSchema = z.strictObject({ messages: z.tuple([tutorMessageSchema, tutorMessageSchema]), options: assistantOptionsSchema });
/** `PUT /ai-messages/{id}/rating` */
export const rateMessageRequestSchema = z.strictObject({ rating: z.enum(["helpful", "wrong"]).nullable() });
/** `POST /ai-messages/{id}/flashcards`. Suggestions only. The page saves the chosen ones with `POST /flashcards`. */
export const suggestedCardsResponseSchema = z.strictObject({ items: z.array(z.strictObject({ front: text, back: text })).max(10) });

// ---- Drafts for teachers ----

export const draftKinds = ["questions", "lessonPlan", "explanation", "translation", "feedback"] as const;
/** `POST /ai-drafts`. Only for a course of one's own. `feedback` also needs staff help to be on. */
export const askDraftRequestSchema = z.strictObject({
  id,
  courseId: id,
  kind: z.enum(draftKinds),
  /** Lessons and documents of this course to work from. */
  lessonIds: z.array(id).max(10),
  documentIds: z.array(id).max(10),
  instructions: messageSchema(4000),
  count: z.int().min(1).max(10).nullable(),
});
export const aiDraftSchema = z.strictObject({
  id,
  courseId: id,
  kind: z.enum(draftKinds),
  state: z.enum(["working", "ready", "failed"]),
  createdAt: moment,
  /** Set when `kind` is `questions`. They are in no question bank until the tutor keeps them. */
  questions: z.array(questionContentSchema).max(10).nullable(),
  text: z.string().max(20_000).nullable(),
  sources: z.array(citationSchema).max(20),
  keptQuestionIds: z.array(id).max(10),
});
export type AiDraft = z.infer<typeof aiDraftSchema>;
/** `GET /ai-drafts`, `GET /ai-drafts/{id}` and `DELETE /ai-drafts/{id}`. One's own. */
export const aiDraftsQuerySchema = pageQuerySchema.extend({ courseId: id.optional() });
export const aiDraftsResponseSchema = pageSchema(aiDraftSchema);
/** `POST /ai-drafts/{id}/keep`. Makes ordinary drafts in the question bank. The tutor still has to finish each one. */
export const keepDraftRequestSchema = z.strictObject({ questions: z.array(z.int().min(0).max(9)).min(1).max(10) });

// ---- The owner ----

/** `GET /managed-ai` and `PUT /managed-ai`. Turning it on also needs a provider and `AI_ALLOWED` on the server. */
export const aiSettingsSchema = z.strictObject({
  version: versionSchema,
  tutorOn: z.boolean(),
  draftsOn: z.boolean(),
  messagesPerDay: z.int().min(0).max(200),
  draftsPerDay: z.int().min(0).max(100),
  /** Both are stopped when the month's costs reach this. */
  monthlyLimitCents: centsSchema,
  /** The days that a conversation is kept after its last message. */
  keepDays: z.int().min(1).max(365),
});
export const managedAiSchema = aiSettingsSchema.extend({
  provider: z.enum(["none", "simulated", "live"]),
  canTurnOn: z.boolean(),
  spentCents: centsSchema.nullable(),
  spentAsOf: moment.nullable(),
  /** It stops asking after repeated failures, and tries again by itself. */
  isPausedByFailures: z.boolean(),
  answered: count,
  failed: count,
  ratedWrong: count,
});
export type ManagedAi = z.infer<typeof managedAiSchema>;
/** `GET /managed-ai/reports`. Answers that students called wrong, or that had to do with safety. Without the student's name. The words go when the conversation goes. */
export const aiReportsResponseSchema = pageSchema(z.strictObject({ id, at: moment, why: z.enum(["wrong", "safety"]), question: text, answer: text, isDone: z.boolean() }));
/** `POST /managed-ai/reports/{id}/done` */
export const finishAiReportRequestSchema = z.strictObject({ note: messageSchema(1000) });

// ---- The help chat ----

/** The six quick questions of the launcher. Their answers are reviewed text of ours, and are never shown as a live answer. */
export const helpTopics = ["enrol", "findLessons", "notes", "payment", "refund", "moreHelp"] as const;
export type HelpTopic = (typeof helpTopics)[number];
/** `POST /help-chats/ticket`. Opens an ordinary ticket. The student sees and chooses what goes with it. */
export const ticketFromChatRequestSchema = z.strictObject({
  topic: z.enum(helpTopics).nullable(),
  subject: lineSchema(150).min(1),
  message: messageSchema(4000),
  history: z.array(z.strictObject({ from: z.enum(["student", "help"]), text: messageSchema(2000) })).max(20),
});
