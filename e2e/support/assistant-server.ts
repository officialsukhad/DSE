import type { BrowserContext } from "@playwright/test";
import {
  askTutorRequestSchema,
  askTutorResponseSchema,
  assistantOptionsSchema,
  conversationSchema,
  conversationsQuerySchema,
  conversationsResponseSchema,
  conversationSummarySchema,
  rateMessageRequestSchema,
  startConversationRequestSchema,
  suggestedCardsResponseSchema,
  type AssistantOptions,
  type Conversation,
  type TutorMessage,
} from "../../src/contracts/assistant";
import { exampleAssistantOptions, exampleConversation } from "../../tests/support/operations-examples";
import { GameServer } from "./game-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";

const answer = exampleConversation.messages[1] as Extract<TutorMessage, { from: "ai" }>;

const summaryOf = ({ id, title, place, updatedAt }: Conversation) => ({ id, title, place, updatedAt });

/** The AI tutor with fixed, made-up answers. It is off until a test turns it on. */
export class AssistantServer extends GameServer {
  aiOptions: AssistantOptions = structuredClone(exampleAssistantOptions);
  conversations: Conversation[] = [];
  /** What the next answers look like. */
  nextAnswer: Partial<typeof answer> = {};

  constructor(identity: IdentityServer) {
    super(identity);
    this.on("GET /assistant-options", ({ context }) => {
      this.identity.readyViewer(context);
      return ok(assistantOptionsSchema, this.aiOptions);
    });
    this.on("GET /ai-conversations", ({ context, query }) => {
      this.asks(context);
      read(conversationsQuerySchema, query);
      return ok(conversationsResponseSchema, { items: this.conversations.map((one) => summaryOf(one)), nextCursor: null });
    });
    this.on("POST /ai-conversations", ({ context, request }) => {
      this.asks(context);
      const { id, place } = read(startConversationRequestSchema, this.body(request));
      const known = this.conversations.find((one) => one.id === id);
      const made = known ?? { ...structuredClone(exampleConversation), id, place, messages: [] };
      if (!known) this.conversations.unshift(made);
      return ok(conversationSummarySchema, summaryOf(made), 201);
    });
    this.on("GET /ai-conversations/*", ({ context, parts: [id] }) => ok(conversationSchema, this.conversation(context, id!)));
    this.on("DELETE /ai-conversations/*", ({ context, parts: [id] }) => {
      const found = this.conversation(context, id!);
      this.conversations = this.conversations.filter((one) => one !== found);
      return { status: 204 };
    });
    this.on("POST /ai-conversations/*/messages", ({ context, request, parts: [id] }) => {
      const conversation = this.conversation(context, id!);
      const { tutor, isPausedForTest } = this.aiOptions;
      if (isPausedForTest) throw new Refusal("ACTION_FORBIDDEN");
      if (tutor.state === "busy") throw new Refusal("PROVIDER_UNAVAILABLE");
      if (tutor.state === "limitReached") throw new Refusal("ACTION_FORBIDDEN");
      const asked = read(askTutorRequestSchema, this.body(request));
      const known = conversation.messages.findIndex((one) => one.id === asked.id);
      if (known < 0) {
        const number = String(conversation.messages.length).padStart(12, "0");
        conversation.messages.push({ from: "student", id: asked.id, at: answer.at, text: asked.text }, { ...structuredClone(answer), id: `00000000-0000-4000-9000-${number}`, ...this.nextAnswer });
        tutor.messagesLeft--;
        if (tutor.messagesLeft === 0) tutor.state = "limitReached";
      }
      const from = known < 0 ? conversation.messages.length - 2 : known;
      return ok(askTutorResponseSchema, { messages: conversation.messages.slice(from, from + 2) as [TutorMessage, TutorMessage], options: this.aiOptions });
    });
    this.on("PUT /ai-messages/*/rating", ({ context, request, parts: [id] }) => {
      const message = this.aiMessage(context, id!);
      message.rating = read(rateMessageRequestSchema, this.body(request)).rating;
      return { status: 204 };
    });
    this.on("POST /ai-messages/*/flashcards", ({ context, parts: [id] }) => {
      this.aiMessage(context, id!);
      return ok(suggestedCardsResponseSchema, { items: [{ front: "What is \\(x^2\\)?", back: "A made-up back." }] });
    });
  }

  turnAiOn() {
    Object.assign(this.aiOptions, { tutor: { state: "ready", messagesLeft: 3, resetsAt: "2027-01-05T16:00:00.000Z" }, isSimulated: true });
  }

  private asks(context: BrowserContext) {
    this.learner(context, false);
    if (this.aiOptions.tutor.state === "off") throw new Refusal("FEATURE_UNAVAILABLE");
  }
  private conversation(context: BrowserContext, id: string) {
    this.asks(context);
    const found = this.conversations.find((one) => one.id === id);
    if (!found) throw new Refusal("NOT_FOUND");
    return found;
  }
  private aiMessage(context: BrowserContext, id: string) {
    this.asks(context);
    const found = this.conversations.flatMap(({ messages }) => messages).find((one) => one.id === id);
    if (found?.from !== "ai") throw new Refusal("NOT_FOUND");
    return found;
  }
}
