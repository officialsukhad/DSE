import type { BrowserContext } from "@playwright/test";
import {
  aiDraftSchema,
  aiDraftsQuerySchema,
  aiDraftsResponseSchema,
  aiReportsResponseSchema,
  aiSettingsSchema,
  askDraftRequestSchema,
  finishAiReportRequestSchema,
  keepDraftRequestSchema,
  managedAiSchema,
  ticketFromChatRequestSchema,
  type AiDraft,
  type ManagedAi,
} from "../../src/contracts/assistant";
import { ticketSchema } from "../../src/contracts/tickets";
import { exampleTicket } from "../../tests/support/commerce-examples";
import { exampleAiDraft, exampleManagedAi } from "../../tests/support/operations-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";
import { StaffGameServer } from "./staff-game-server";

/** AI for staff with made-up drafts, and the ticket that a student opens from the help. */
export class AiStaffServer extends StaffGameServer {
  aiDrafts: AiDraft[] = [];
  /** What the next draft looks like. */
  nextDraft: Partial<AiDraft> = {};
  managedAi: ManagedAi = structuredClone(exampleManagedAi);
  aiReports = [{ id: "00000000-0000-4000-8000-000000009501", at: exampleAiDraft.createdAt, why: "wrong" as const, question: "What is 1 + 1?", answer: "3", isDone: false }];

  constructor(identity: IdentityServer) {
    super(identity);
    const writes = (context: BrowserContext) => {
      this.staff(context, "aiDraft.create");
      if (this.aiOptions.drafts.state === "off") throw new Refusal("FEATURE_UNAVAILABLE");
    };
    const draft = (context: BrowserContext, id: string | undefined) => {
      writes(context);
      const found = this.aiDrafts.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      return found;
    };
    this.on("GET /ai-drafts", ({ context, query }) => {
      writes(context);
      const { courseId } = read(aiDraftsQuerySchema, query);
      return ok(aiDraftsResponseSchema, { items: this.aiDrafts.filter((one) => !courseId || one.courseId === courseId), nextCursor: null });
    });
    this.on("POST /ai-drafts", ({ context, request }) => {
      writes(context);
      const { id, courseId, kind } = read(askDraftRequestSchema, this.body(request));
      const known = this.aiDrafts.find((one) => one.id === id);
      const isQuestions = kind === "questions";
      const made = known ?? { ...structuredClone(exampleAiDraft), id, courseId, kind, ...(!isQuestions && { questions: null, text: "A made-up draft." }), ...this.nextDraft };
      if (!known) this.aiDrafts.unshift(made);
      return ok(aiDraftSchema, made, 201);
    });
    this.on("GET /ai-drafts/*", ({ context, parts: [id] }) => ok(aiDraftSchema, draft(context, id)));
    this.on("DELETE /ai-drafts/*", ({ context, parts: [id] }) => {
      const found = draft(context, id);
      this.aiDrafts = this.aiDrafts.filter((one) => one !== found);
      return { status: 204 };
    });
    this.on("POST /ai-drafts/*/keep", ({ context, request, parts: [id] }) => {
      const found = draft(context, id);
      const { questions } = read(keepDraftRequestSchema, this.body(request));
      const kept = questions.map((index) => this.addQuestion(found.questions![index]!, { latest: null }).id);
      return ok(aiDraftSchema, Object.assign(found, { keptQuestionIds: [...found.keptQuestionIds, ...kept] }));
    });
    this.on("GET /managed-ai", ({ context }) => {
      this.staff(context, "setting.edit");
      return ok(managedAiSchema, this.managedAi);
    });
    this.on("PUT /managed-ai", ({ context, request }) => {
      this.staff(context, "setting.edit");
      const { version, ...settings } = read(aiSettingsSchema, this.body(request));
      if (this.managedAi.version !== version) throw new Refusal("CONFLICT");
      if ((settings.tutorOn || settings.draftsOn) && !this.managedAi.canTurnOn) throw new Refusal("ACTION_FORBIDDEN");
      this.proven(context);
      return ok(managedAiSchema, Object.assign(this.managedAi, settings, { version: version + 1 }));
    });
    this.on("GET /managed-ai/reports", ({ context }) => {
      this.staff(context, "setting.edit");
      return ok(aiReportsResponseSchema, { items: this.aiReports, nextCursor: null });
    });
    this.on("POST /managed-ai/reports/*/done", ({ context, request, parts: [id] }) => {
      this.staff(context, "setting.edit");
      read(finishAiReportRequestSchema, this.body(request));
      const found = this.aiReports.find((one) => one.id === id);
      if (!found) throw new Refusal("NOT_FOUND");
      found.isDone = true;
      return { status: 204 };
    });
    this.on("POST /help-chats/ticket", ({ context, request }) => {
      this.learner(context, false);
      const { subject, message, history } = read(ticketFromChatRequestSchema, this.body(request));
      const [first] = exampleTicket.messages;
      this.ticket = { ...structuredClone(exampleTicket), subject, order: null, messages: [{ ...first!, from: "student", text: [message, ...history.map(({ text }) => text)].join("\n\n") }] };
      return ok(ticketSchema, this.ticket, 201);
    });
  }

  turnDraftsOn() {
    Object.assign(this.aiOptions, { drafts: { state: "ready", draftsLeft: 2, resetsAt: null }, isSimulated: true });
  }
}
