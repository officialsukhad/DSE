import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema } from "./catalogue";
import { currencySchema, centsSchema, messageSchema, orderNumberSchema, orderStates } from "./commerce";
import { nameSchema, phoneSchema } from "./identity";

/** Support tickets about payments and access. The rules are in docs/contracts/s04-commerce.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const versionSchema = z.int().positive();
const title = z.strictObject({ en: text, "zh-HK": text });

export const ticketTopics = ["payment", "refund", "access", "other"] as const;
/** `open` waits for staff and `answered` waits for the student. */
export const ticketStates = ["open", "answered", "closed"] as const;
export type TicketState = (typeof ticketStates)[number];

const subjectSchema = lineSchema(150).min(1);
const wordsSchema = messageSchema(4000);

// ---- The student ----

const ticketShape = {
  id,
  number: orderNumberSchema,
  subject: subjectSchema,
  topic: z.enum(ticketTopics),
  state: z.enum(ticketStates),
  createdAt: moment,
  updatedAt: moment,
};

/** `GET /tickets`, last changed first. For a student, only messages, closing and opening again change `updatedAt`. */
export const ticketSummarySchema = z.strictObject(ticketShape);
export type TicketSummary = z.infer<typeof ticketSummarySchema>;
export const ticketsResponseSchema = pageSchema(ticketSummarySchema);

/** `GET /tickets/{id}`, and the reply to every request about it. A private note never appears, not even as a gap. */
export const ticketSchema = z.strictObject({
  ...ticketShape,
  order: z.strictObject({ id, number: orderNumberSchema }).nullable(),
  /** Oldest first. Staff are only ever `support`, without a name. */
  messages: z.array(z.strictObject({ id, at: moment, from: z.enum(["student", "support"]), text })).min(1),
  /** What the student said about the help. Null until then. */
  feedback: z.strictObject({ stars: z.int().min(1).max(5), comment: text.nullable() }).nullable(),
});
export type Ticket = z.infer<typeof ticketSchema>;

/** `POST /tickets` */
export const openTicketRequestSchema = z.strictObject({
  topic: z.enum(ticketTopics),
  subject: subjectSchema,
  message: wordsSchema,
  /** One of the student's own orders. */
  orderId: id.nullable(),
});

/** `POST /tickets/{id}/messages`. Writing in a closed ticket opens it again. */
export const ticketMessageRequestSchema = z.strictObject({ message: wordsSchema });

// ---- Staff ----

/** `GET /managed-tickets`. The one that has waited longest comes first. */
export const managedTicketsQuerySchema = pageQuerySchema.extend({
  state: z.enum(ticketStates).optional(),
  topic: z.enum(ticketTopics).optional(),
  assigned: z.enum(["me", "nobody"]).optional(),
  /** A ticket number, or words in the subject. */
  q: lineSchema(100).min(2).optional(),
});
export const managedTicketSummarySchema = ticketSummarySchema.extend({
  /** Null while nobody has taken it. */
  assignee: z.strictObject({ name: text, isMe: z.boolean() }).nullable(),
});
export type ManagedTicketSummary = z.infer<typeof managedTicketSummarySchema>;
export const managedTicketsResponseSchema = pageSchema(managedTicketSummarySchema);

export const ticketActions = ["take", "release", "close", "reopen"] as const;
export type TicketAction = (typeof ticketActions)[number];

/** `GET /managed-tickets/{id}`, and the reply to every request about it. */
export const managedTicketSchema = managedTicketSummarySchema.extend({
  version: versionSchema,
  /** Oldest first. */
  messages: z
    .array(z.strictObject({ id, at: moment, from: z.enum(["student", "support", "note"]), byName: text.nullable(), text }))
    .min(1),
  /** Null unless this person has taken the ticket and it is not closed. */
  context: z
    .strictObject({
      student: z.strictObject({ id: z.uuid().optional(), name: text, email: z.email() }),
      /** The order the ticket is about. No payment details. */
      order: z
        .strictObject({
          number: orderNumberSchema,
          state: z.enum(orderStates),
          createdAt: moment,
          titles: z.array(title).min(1),
          currency: currencySchema,
          totalCents: centsSchema,
          refundedCents: centsSchema,
        })
        .nullable(),
      access: z.array(z.strictObject({ title, state: z.enum(["upcoming", "active", "ended"]), startsAt: moment, endsAt: moment })),
    })
    .nullable(),
  canReply: z.boolean(),
  actions: z.array(z.enum(ticketActions)),
});
export type ManagedTicket = z.infer<typeof managedTicketSchema>;

/** `POST /managed-tickets/{id}/messages`. A `note` is only ever for staff. */
export const staffMessageRequestSchema = z.strictObject({ kind: z.enum(["reply", "note"]), message: wordsSchema });

/** `POST /managed-tickets/{id}/actions` */
export const ticketActionRequestSchema = z.strictObject({ action: z.enum(ticketActions), version: versionSchema });

/** `POST /managed-tickets/{id}/parent-contact`. It is a write, because every look is recorded. */
export const parentContactViewSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("none") }),
  /** Changed in the last 7 days, so it cannot be used, and is not shown. */
  z.strictObject({ state: z.literal("tooNew"), usableFrom: moment }),
  z.strictObject({ state: z.literal("usable"), name: nameSchema, phone: phoneSchema }),
]);
export type ParentContactView = z.infer<typeof parentContactViewSchema>;

/** `POST /managed-tickets/{id}/parent-calls`. Saves a private note and tells the student by email that the call took place. */
export const parentCallRequestSchema = z.strictObject({ summary: wordsSchema });
