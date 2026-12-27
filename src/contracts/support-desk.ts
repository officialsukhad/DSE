import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { daySchema } from "./learning";
import { titleSchema, versionSchema } from "./materials";
import { shareSchema } from "./performance";

/**
 * What S09 adds around the tickets of tickets.ts, which stay as they are.
 * Everything here is for staff, except the opening hours and the feedback.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();
const person = z.strictObject({ personId: id, name: text });

/** `GET /support-options`, for anyone. The chat launcher and the help page say honestly when a person will read it. */
export const supportOptionsSchema = z.strictObject({
  isOpenNow: z.boolean(),
  opensAt: moment.nullable(),
  /** Weekdays from 10:00 to 18:00 in Hong Kong. Public holidays are entered in the settings. */
  hours: z.strictObject({ from: z.string(), to: z.string() }),
});
export type SupportOptions = z.infer<typeof supportOptionsSchema>;

/** `PUT /tickets/{id}/feedback`. After it was closed or answered, by the student only. It can be changed for 14 days. */
export const ticketFeedbackSchema = z.strictObject({ stars: z.int().min(1).max(5), comment: messageSchema(1000).nullable() });

export const ticketQueues = ["general", "payments", "access", "technical", "community"] as const;
export const ticketPriorities = ["low", "normal", "high", "urgent"] as const;
export const escalationTargets = ["finance", "tutor", "admin"] as const;
/** `GET /managed-tickets/{id}/case`, beside `GET /managed-tickets/{id}`. */
export const ticketCaseSchema = z.strictObject({
  ticketId: id,
  version: versionSchema,
  queue: z.enum(ticketQueues),
  priority: z.enum(ticketPriorities),
  /** The first answer should come before this, counted in opening hours. Null once it has been given. */
  answerBy: moment.nullable(),
  assignee: person.nullable(),
  escalation: z
    .strictObject({
      id,
      to: z.enum(escalationTargets),
      state: z.enum(["waiting", "answered"]),
      question: text,
      answer: text.nullable(),
      askedAt: moment,
      answeredAt: moment.nullable(),
    })
    .nullable(),
  feedback: ticketFeedbackSchema.nullable(),
  canAssign: z.boolean(),
  canEscalate: z.boolean(),
});
export type TicketCase = z.infer<typeof ticketCaseSchema>;
/** `POST /managed-tickets/{id}/case/actions`. Every change is kept in the ticket's history. */
export const ticketCaseActionRequestSchema = z.discriminatedUnion("action", [
  /** To oneself or a colleague, also when someone else has it. */
  z.strictObject({ action: z.literal("assign"), version: versionSchema, personId: id }),
  z.strictObject({ action: z.literal("sort"), version: versionSchema, queue: z.enum(ticketQueues), priority: z.enum(ticketPriorities) }),
  /** Finance gets the order's number, and a tutor only the question. Neither gets the ticket's messages. */
  z.strictObject({ action: z.literal("escalate"), version: versionSchema, to: z.enum(escalationTargets), courseId: id.nullable(), question: messageSchema(2000) }),
  z.strictObject({ action: z.literal("takeBack"), version: versionSchema }),
]);
/** `GET /managed-cases`: the work list, with `queue`, `priority` and what is late. The summaries of tickets.ts stay. */
export const casesOverviewQuerySchema = pageQuerySchema.extend({
  queue: z.enum(ticketQueues).optional(),
  priority: z.enum(ticketPriorities).optional(),
  assigneeId: id.optional(),
  isLate: z.stringbool().optional(),
  isEscalated: z.stringbool().optional(),
});
export const caseSummarySchema = ticketCaseSchema.pick({ ticketId: true, queue: true, priority: true, answerBy: true, assignee: true }).extend({
  number: text,
  subject: text,
  state: z.enum(["open", "answered", "closed"]),
  isLate: z.boolean(),
  isEscalated: z.boolean(),
  updatedAt: moment,
});
export type CaseSummary = z.infer<typeof caseSummarySchema>;
export const casesOverviewResponseSchema = pageSchema(caseSummarySchema);
/** `GET /support-staff`. Who a ticket can be given to. */
export const supportStaffResponseSchema = pageSchema(person.extend({ openTickets: count }));

/** `GET /escalations`. For Finance, a tutor or a Super admin: only what was sent to them. */
export const escalationSchema = z.strictObject({
  id,
  version: versionSchema,
  to: z.enum(escalationTargets),
  state: z.enum(["waiting", "answered"]),
  question: text,
  answer: text.nullable(),
  askedAt: moment,
  order: z.strictObject({ id, number: text }).nullable(),
  course: z.strictObject({ id, title: titleSchema }).nullable(),
});
export type Escalation = z.infer<typeof escalationSchema>;
export const escalationsQuerySchema = pageQuerySchema.extend({ state: escalationSchema.shape.state.optional() });
export const escalationsResponseSchema = pageSchema(escalationSchema);
/** `POST /escalations/{id}/answer`. It goes to the support colleague as a note, never straight to the student. */
export const answerEscalationRequestSchema = z.strictObject({ version: versionSchema, answer: messageSchema(2000) });

/** `GET` and `POST /reply-templates`, `PUT /reply-templates/{id}`. Text that staff can start a reply from. They always send it themselves. */
export const replyTemplateSchema = z.strictObject({
  id,
  version: versionSchema,
  name: lineSchema(100).min(1),
  queue: z.enum(ticketQueues).nullable(),
  text: z.strictObject({ en: messageSchema(4000), "zh-HK": messageSchema(4000) }),
  archived: z.boolean(),
});
export type ReplyTemplate = z.infer<typeof replyTemplateSchema>;
export const replyTemplatesResponseSchema = pageSchema(replyTemplateSchema);
export const createTemplateRequestSchema = replyTemplateSchema.omit({ id: true, version: true, archived: true });
export const saveTemplateRequestSchema = replyTemplateSchema.omit({ id: true });

/** `GET /support-report?from=&to=`. Minutes count only opening hours. */
export const supportReportSchema = z.strictObject({
  from: daySchema,
  to: daySchema,
  asOf: moment,
  opened: count,
  closed: count,
  reopened: count,
  waiting: count,
  late: count,
  /** The middle value. Null when there is none. */
  firstAnswerMinutes: count.nullable(),
  closingMinutes: count.nullable(),
  answeredInTime: shareSchema,
  stars: z.strictObject({ average: z.number().min(1).max(5).nullable(), count }),
  queues: z.array(z.strictObject({ queue: z.enum(ticketQueues), opened: count, waiting: count })),
});
export type SupportReport = z.infer<typeof supportReportSchema>;
