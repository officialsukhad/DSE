import "server-only";
import { sql, type Transaction } from "kysely";
import { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import {
  supportOptionsSchema,
  type answerEscalationRequestSchema, type casesOverviewQuerySchema, type casesOverviewResponseSchema, type CaseSummary, type createTemplateRequestSchema, type Escalation,
  type escalationsQuerySchema, type escalationsResponseSchema, type ReplyTemplate, type replyTemplatesResponseSchema, type saveTemplateRequestSchema, type SupportOptions, type SupportReport,
  type supportStaffResponseSchema, type TicketCase, type ticketCaseActionRequestSchema, type ticketFeedbackSchema,
} from "../../contracts/support-desk";
import { cached } from "../cache/cached";
import { asVisitor } from "../database/access";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { requirePermission, type Session } from "../identity/session";
import { once } from "../publishing/once";

/** What is beside a ticket: its queue, who has it, questions to colleagues elsewhere, and how the student rated it. */

type PageQuery = z.infer<typeof pageQuerySchema>;

// ---- Anyone ----

const hoursSchema = supportOptionsSchema.shape.hours.extend({ next: z.array(z.tuple([z.string(), z.string()])) });
/** The next two times are enough, because a copy is kept for minutes. */
const readHours = cached("supportHours", hoursSchema, async () => {
  const { rows } = await asVisitor((database) => sql<{ hours: z.infer<typeof hoursSchema> }>`select app.support_hours() as hours`.execute(database));
  return rows[0]!.hours;
});
export async function supportOptions(): Promise<SupportOptions> {
  const { from, to, next } = await readHours();
  const now = new Date().toISOString();
  const [opens] = next.find(([, closes]) => closes > now) ?? [];
  const isOpenNow = opens !== undefined && opens <= now;
  return { isOpenNow, opensAt: isOpenNow ? null : (opens ?? null), hours: { from, to } };
}

// ---- Cases ----

type SummaryRow = Omit<CaseSummary, "answerBy" | "updatedAt"> & { readonly answerBy: Date | null; readonly updatedAt: Date };

/** Those that wait for staff first: the urgent ones, and of those the one whose answer is due first. */
export function listTicketCases(
  session: Session,
  { cursor, limit, queue, priority, assigneeId, isLate, isEscalated }: z.infer<typeof casesOverviewQuerySchema>,
): Promise<z.infer<typeof casesOverviewResponseSchema>> {
  const cursors = pageCursors("managedCases", queue, priority, assigneeId, isLate, isEscalated);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SummaryRow & { place: string }>`
      select * from (
        select *, case when state = 'open'
          then array_position(array['urgent', 'high', 'normal', 'low'], priority) * 100000000000000 + (extract(epoch from coalesce(answer_by, waiting_since)) * 1000)::bigint
          else 600000000000000 - (extract(epoch from updated_at) * 1000)::bigint end as place
        from app.managed_cases
        where ${queue ? sql`queue = ${queue}` : sql`true`} and ${priority ? sql`priority = ${priority}` : sql`true`}
          and ${assigneeId ? sql`assignee_id = ${assigneeId}` : sql`true`}
          and ${isLate === undefined ? sql`true` : sql`is_late = ${isLate}`} and ${isEscalated === undefined ? sql`true` : sql`is_escalated = ${isEscalated}`}
      ) cases
      where ${after ? sql`(place, ticket_id) > (${after.value}, ${after.id})` : sql`true`} order by place, ticket_id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, ticketId }) => ({ value: Number(place), id: ticketId }), (row) => ({
      ticketId: row.ticketId, number: row.number, subject: row.subject, state: row.state, queue: row.queue, priority: row.priority,
      answerBy: row.answerBy?.toISOString() ?? null, assignee: row.assignee, isLate: row.isLate, isEscalated: row.isEscalated, updatedAt: row.updatedAt.toISOString(),
    }));
  });
}

async function findCase(transaction: Transaction<PersonTables>, id: string): Promise<TicketCase> {
  const { rows } = await sql<Omit<TicketCase, "answerBy" | "canAssign" | "canEscalate"> & { answerBy: Date | null; canAssign: boolean | null; canEscalate: boolean | null }>`
    select ticket_id, version, queue, priority, answer_by, assignee, escalation, feedback, can_assign, can_escalate
    from app.managed_cases left join lateral app.ticket_case_details(ticket_id) details on true where ticket_id = ${id}
  `.execute(transaction);
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  return { ...row, answerBy: row.answerBy?.toISOString() ?? null, canAssign: row.canAssign === true, canEscalate: row.canEscalate === true };
}
export const readTicketCase = (session: Session, id: string): Promise<TicketCase> => asSignedIn(session, (transaction) => findCase(transaction, id));

export const actOnTicketCase = (session: Session, id: string, body: z.infer<typeof ticketCaseActionRequestSchema>, key: string): Promise<TicketCase> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "ticketCases.act", key, body: [id, body] }, async () => {
      const { action, version, ...details } = body;
      await sql`select app.act_on_case(${id}, ${version}, ${action}, ${JSON.stringify(details)}::jsonb, ${requestId()})`.execute(transaction);
      return id;
    });
    return findCase(transaction, id);
  });

/** Whoever has the fewest comes first. */
export function listSupportStaff(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof supportStaffResponseSchema>> {
  const cursors = pageCursors("supportStaff");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ personId: string; name: string; openTickets: number }>`
      select * from app.support_staff where ${after ? sql`(open_tickets, person_id) > (${after.value}, ${after.id})` : sql`true`} order by open_tickets, person_id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ openTickets, personId }) => ({ value: openTickets, id: personId }), (row) => row);
  });
}

/** One's own rating, kept apart from the ticket. Saving the same again changes nothing. */
export const rateTicket = (session: Session, id: string, { stars, comment }: z.infer<typeof ticketFeedbackSchema>): Promise<void> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.rate_ticket(${id}, ${stars}, ${comment})`.execute(transaction);
  });

// ---- Questions to others ----

/** Finance, a tutor or a Super admin. The database shows each of them only what was sent to them. */
export const requireAsked = (request: Request): Promise<Session> => requirePermission(request, "dispute.manage", "course.edit", "access.grant");

type EscalationRow = Omit<Escalation, "askedAt"> & { readonly askedAt: Date };
const toEscalation = ({ id, version, to, state, question, answer, askedAt, order, course }: EscalationRow): Escalation => ({
  id, version, to, state, question, answer, askedAt: askedAt.toISOString(), order, course,
});

/** What waits comes first, the longest first. */
export function listEscalations(session: Session, { cursor, limit, state }: z.infer<typeof escalationsQuerySchema>): Promise<z.infer<typeof escalationsResponseSchema>> {
  const cursors = pageCursors("escalations", state);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<EscalationRow & { place: string }>`
      select * from (
        select *, case when state = 'waiting' then (extract(epoch from asked_at) * 1000)::bigint else 20000000000000 - (extract(epoch from asked_at) * 1000)::bigint end as place
        from app.my_escalations where ${state ? sql`state = ${state}` : sql`true`}
      ) asked
      where ${after ? sql`(place, id) > (${after.value}, ${after.id})` : sql`true`} order by place, id limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, id }) => ({ value: Number(place), id }), toEscalation);
  });
}

export const answerEscalation = (session: Session, id: string, body: z.infer<typeof answerEscalationRequestSchema>, key: string): Promise<Escalation> =>
  asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "escalations.answer", key, body: [id, body] }, async () => {
      await sql`select app.answer_escalation(${id}, ${body.version}, ${body.answer}, ${requestId()})`.execute(transaction);
      return id;
    });
    const { rows } = await sql<EscalationRow>`select * from app.my_escalations where id = ${id}`.execute(transaction);
    if (!rows[0]) throw new ApiError("NOT_FOUND");
    return toEscalation(rows[0]);
  });

// ---- Texts to start from ----

const templates = sql`select id, version, name, queue, text, archived, created_at from app.managed_templates`;
const toTemplate = ({ id, version, name, queue, text, archived }: ReplyTemplate): ReplyTemplate => ({ id, version, name, queue, text, archived });

export function listTemplates(session: Session, { cursor, limit }: PageQuery): Promise<z.infer<typeof replyTemplatesResponseSchema>> {
  const cursors = pageCursors("replyTemplates");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<ReplyTemplate & { createdAt: Date }>`
      ${templates} where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`} order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toTemplate);
  });
}

async function findTemplate(transaction: Transaction<PersonTables>, id: string): Promise<ReplyTemplate> {
  const { rows } = await sql<ReplyTemplate>`${templates} where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toTemplate(rows[0]);
}
export const createTemplate = (session: Session, template: z.infer<typeof createTemplateRequestSchema>, key: string): Promise<ReplyTemplate> =>
  asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "replyTemplates.create", key, body: template }, async () => {
      const { rows } = await sql<{ id: string }>`select app.save_template(null, null, ${JSON.stringify(template)}::jsonb) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findTemplate(transaction, id);
  });
export const saveTemplate = (session: Session, id: string, { version, ...template }: z.infer<typeof saveTemplateRequestSchema>): Promise<ReplyTemplate> =>
  asSignedIn(session, async (transaction) => {
    await sql`select app.save_template(${id}, ${version}, ${JSON.stringify(template)}::jsonb)`.execute(transaction);
    return findTemplate(transaction, id);
  });

// ---- The report ----

/** Marketing also holds `analytics.view`, and has nothing to do with tickets. */
export const supportReport = (session: Session, { from, to }: { readonly from: string; readonly to: string }): Promise<SupportReport> =>
  asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ report: Omit<SupportReport, "from" | "to" | "asOf"> | null }>`select app.support_report(${from}, ${to}) as report`.execute(transaction);
    if (!rows[0]?.report) throw new ApiError("FORBIDDEN");
    return { from, to, asOf: new Date().toISOString(), ...rows[0].report };
  });
