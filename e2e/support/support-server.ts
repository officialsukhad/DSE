import type { BrowserContext } from "@playwright/test";
import {
  answerEscalationRequestSchema,
  casesOverviewQuerySchema,
  casesOverviewResponseSchema,
  createTemplateRequestSchema,
  escalationSchema,
  escalationsQuerySchema,
  escalationsResponseSchema,
  replyTemplatesResponseSchema,
  replyTemplateSchema,
  saveTemplateRequestSchema,
  supportOptionsSchema,
  supportReportSchema,
  supportStaffResponseSchema,
  ticketCaseActionRequestSchema,
  ticketCaseSchema,
  ticketFeedbackSchema,
  type Escalation,
  type ReplyTemplate,
  type SupportOptions,
  type SupportReport,
  type TicketCase,
} from "../../src/contracts/support-desk";
import { exampleCase, exampleEscalation, exampleSupportOptions, exampleSupportReport, exampleTemplate, operationsIds } from "../../tests/support/operations-examples";
import { CommunityServer } from "./community-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";

const now = "2027-01-06T02:00:00.000Z";
const colleague = { personId: operationsIds.staff, name: "Test Support" };
const second = { personId: operationsIds.entry, name: "Another Person" };

/** What S09 adds beside the one ticket of commerce-server.ts. Both have one version. */
export class SupportServer extends CommunityServer {
  supportOptions: SupportOptions = structuredClone(exampleSupportOptions);
  case: Omit<TicketCase, "ticketId" | "version"> = { ...structuredClone(exampleCase), assignee: null, escalation: null, canEscalate: true };
  escalations: Escalation[] = [structuredClone(exampleEscalation)];
  templates: ReplyTemplate[] = [structuredClone(exampleTemplate)];
  report: SupportReport = structuredClone(exampleSupportReport);

  constructor(identity: IdentityServer) {
    super(identity);
    this.on("GET /support-options", () => ok(supportOptionsSchema, this.supportOptions));
    this.on("PUT /tickets/*/feedback", ({ context, request, parts: [id] }) => {
      this.learner(context, false);
      if (this.ticket?.id !== id) throw new Refusal("NOT_FOUND");
      if (this.ticket!.state === "open") throw new Refusal("ACTION_FORBIDDEN");
      this.ticket!.feedback = read(ticketFeedbackSchema, this.body(request));
      return { status: 204 };
    });
    this.addCase();
    this.addEscalations();
    this.addTemplates();
  }

  private get wholeCase(): TicketCase {
    const { id: ticketId, version } = this.managedTicket;
    const { ticketId: _, version: __, ...own } = this.case as TicketCase;
    void _;
    void __;
    return { ...own, ticketId, version };
  }

  private addCase() {
    this.on("GET /managed-tickets/*/case", ({ context, parts: [id] }) => {
      this.staff(context, "ticket.view");
      if (id !== this.managedTicket.id) throw new Refusal("NOT_FOUND");
      return ok(ticketCaseSchema, this.wholeCase);
    });
    this.on("POST /managed-tickets/*/case/actions", ({ context, request, parts: [id] }) => {
      this.staff(context, "ticket.reply");
      if (id !== this.managedTicket.id) throw new Refusal("NOT_FOUND");
      const asked = read(ticketCaseActionRequestSchema, this.body(request));
      if (asked.version !== this.managedTicket.version) throw new Refusal("CONFLICT");
      if (asked.action === "sort") Object.assign(this.case, { queue: asked.queue, priority: asked.priority });
      else if (asked.action === "assign") {
        const person = [colleague, second].find(({ personId }) => personId === asked.personId)!;
        this.case.assignee = person;
        this.managedTicket = { ...this.managedTicket, assignee: { name: person.name, isMe: false }, context: null, canReply: false, actions: ["take"] };
      } else if (asked.action === "escalate") {
        if (asked.to === "tutor" && !asked.courseId) throw new Refusal("VALIDATION_FAILED", [{ path: "courseId", code: "REQUIRED" }]);
        this.case.escalation = { id: operationsIds.escalation, to: asked.to, state: "waiting", question: asked.question, answer: null, askedAt: now, answeredAt: null };
        this.case.canEscalate = false;
      } else Object.assign(this.case, { escalation: null, canEscalate: true });
      this.managedTicket = { ...this.managedTicket, version: this.managedTicket.version + 1 };
      return ok(ticketCaseSchema, this.wholeCase);
    });
    this.on("GET /managed-cases", ({ context, query }) => {
      this.staff(context, "ticket.view");
      const asked = read(casesOverviewQuerySchema, query);
      const { ticketId, queue, priority, answerBy, assignee, escalation } = this.wholeCase;
      const { number, subject, state, updatedAt } = this.managedTicket;
      const isEscalated = escalation?.state === "waiting";
      const isFound = (!asked.queue || asked.queue === queue) && (!asked.priority || asked.priority === priority) && !asked.isLate && (!asked.isEscalated || isEscalated);
      return ok(casesOverviewResponseSchema, { items: isFound ? [{ ticketId, queue, priority, answerBy, assignee, number, subject, state, updatedAt, isLate: false, isEscalated }] : [], nextCursor: null });
    });
    this.on("GET /support-staff", ({ context }) => {
      this.staff(context, "ticket.reply");
      return ok(supportStaffResponseSchema, { items: [{ ...colleague, openTickets: 1 }, { ...second, openTickets: 3 }], nextCursor: null });
    });
    this.on("GET /support-report", ({ context, query }) => {
      this.staff(context, "analytics.view");
      return ok(supportReportSchema, { ...this.report, from: query.get("from")!, to: query.get("to")! });
    });
  }

  private addEscalations() {
    /** Each team sees only what was sent to it. */
    const teamOf = (context: BrowserContext) => {
      const viewer = this.identity.readyViewer(context);
      if (!viewer) throw new Refusal("UNAUTHENTICATED");
      const { workspaces } = viewer;
      return (["finance", "tutor", "admin"] as const).find((workspace) => workspaces.includes(workspace)) ?? null;
    };
    this.on("GET /escalations", ({ context, query }) => {
      const team = teamOf(context);
      if (!team) throw new Refusal("ACTION_FORBIDDEN");
      const { state } = read(escalationsQuerySchema, query);
      return ok(escalationsResponseSchema, { items: this.escalations.filter((one) => one.to === team && (!state || one.state === state)), nextCursor: null });
    });
    this.on("POST /escalations/*/answer", ({ context, request, parts: [id] }) => {
      const found = this.escalations.find((one) => one.id === id && one.to === teamOf(context));
      if (!found) throw new Refusal("NOT_FOUND");
      const { version, answer } = read(answerEscalationRequestSchema, this.body(request));
      if (version !== found.version || found.state === "answered") throw new Refusal("CONFLICT");
      Object.assign(found, { version: version + 1, answer, state: "answered" });
      return ok(escalationSchema, found);
    });
  }

  private addTemplates() {
    this.on("GET /reply-templates", ({ context }) => {
      this.staff(context, "ticket.reply");
      return ok(replyTemplatesResponseSchema, { items: this.templates, nextCursor: null });
    });
    this.on("POST /reply-templates", ({ context, request }) => {
      this.staff(context, "ticket.reply");
      const template: ReplyTemplate = { id: operationsIds.entry, version: 1, archived: false, ...read(createTemplateRequestSchema, this.body(request)) };
      this.templates.push(template);
      return ok(replyTemplateSchema, template, 201);
    });
    this.on("PUT /reply-templates/*", ({ context, request, parts: [id] }) => {
      this.staff(context, "ticket.reply");
      const template = this.templates.find((one) => one.id === id);
      if (!template) throw new Refusal("NOT_FOUND");
      const { version, ...content } = read(saveTemplateRequestSchema, this.body(request));
      if (version !== template.version) throw new Refusal("CONFLICT");
      return ok(replyTemplateSchema, Object.assign(template, content, { version: version + 1 }));
    });
  }
}
