import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type {
  ManagedTicket,
  ManagedTicketSummary,
  managedTicketsQuerySchema,
  managedTicketsResponseSchema,
  ParentContactView,
  staffMessageRequestSchema,
  ticketActionRequestSchema,
} from "../../contracts/tickets";
import { toIso } from "../commerce/orders";
import { studentName, type StudentRow } from "../commerce/staff-search";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import type { Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { once } from "../publishing/once";
import { toSummary, type SummaryRow } from "./tickets";

/**
 * Tickets as staff see them. The database shows whose a ticket is only to the person who has taken it, and lets nobody
 * handle their own.
 */

type StaffRow = SummaryRow & { readonly isTaken: boolean; readonly isMine: boolean } & { readonly [Key in keyof StudentRow]: StudentRow[Key] | null };

/** Everyone who gets this far has given their name. The dash is for an account without one. */
const nameOf = ({ firstName, lastName, nameOrder }: Pick<StaffRow, keyof StudentRow>): string =>
  firstName !== null && nameOrder !== null ? studentName({ firstName, lastName, nameOrder }) : "–";

const toManaged = (row: StaffRow): ManagedTicketSummary => ({
  ...toSummary(row),
  assignee: row.isTaken ? { name: nameOf(row), isMe: row.isMine } : null,
});

/** Those that wait for staff come first, the longest first. Then the rest, last changed first. */
export function listManagedTickets(
  session: Session,
  { cursor, limit, state, topic, assigned, q }: z.infer<typeof managedTicketsQuerySchema>,
): Promise<z.infer<typeof managedTicketsResponseSchema>> {
  const cursors = pageCursors("managedTickets", state, topic, assigned, q);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<StaffRow & { place: string }>`
      select * from (
        select tickets.*, case when state = 'open' then (extract(epoch from waiting_since) * 1000)::bigint
          else 20000000000000 - (extract(epoch from updated_at) * 1000)::bigint end as place
        from app.managed_tickets tickets
        where ${state ? sql`state = ${state}` : sql`true`}
          and ${topic ? sql`topic = ${topic}` : sql`true`}
          and ${assigned ? (assigned === "me" ? sql`is_mine` : sql`not is_taken`) : sql`true`}
          and ${
            q
              ? sql`(number = ${q.toUpperCase()} or (btrim(app.search_words(${q})) <> ''
                  and strpos(app.search_words(subject), rtrim(app.search_words(${q}))) > 0))`
              : sql`true`
          }
      ) tickets
      where ${after ? sql`(place, id) > (${after.value}, ${after.id})` : sql`true`}
      order by place, id
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ place, id }) => ({ value: Number(place), id }), toManaged);
  });
}

type Message = Omit<ManagedTicket["messages"][number], "byName"> & { readonly by: StudentRow | null };
type ContextRow = StudentRow & Pick<NonNullable<ManagedTicket["context"]>, "order" | "access"> & { readonly personId: string; readonly email: string };

export const readManagedTicket = (session: Session, id: string): Promise<ManagedTicket> =>
  asSignedIn(session, (transaction) => findTicket(transaction, id));

async function findTicket(transaction: Transaction<PersonTables>, id: string): Promise<ManagedTicket> {
  const { rows } = await sql<StaffRow & Pick<ManagedTicket, "version" | "actions" | "canReply"> & { messages: readonly Message[] }>`
    select tickets.*, app.ticket_actions(id) as actions, app.has_taken(id) as can_reply, (
      select jsonb_agg(jsonb_build_object(
        'id', id, 'at', sent_at, 'from', sender, 'text', body,
        'by', case when first_name is not null then jsonb_build_object('firstName', first_name, 'lastName', last_name, 'nameOrder', name_order) end
      ) order by position)
      from app.managed_ticket_messages where ticket_id = tickets.id
    ) as messages
    from app.managed_tickets tickets where id = ${id}
  `.execute(transaction);
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  const { rows: contexts } = await sql<ContextRow>`select * from app.managed_ticket_context where ticket_id = ${id}`.execute(transaction);
  const context = contexts[0];
  return {
    ...toManaged(row),
    version: row.version,
    messages: row.messages.map(({ id, at, from, by, text }) => ({ id, at: toIso(at), from, byName: by && studentName(by), text })),
    context: context
      ? {
          student: { id: context.personId, name: studentName(context), email: context.email },
          order: context.order && { ...context.order, createdAt: toIso(context.order.createdAt) },
          access: context.access.map((access) => ({ ...access, startsAt: toIso(access.startsAt), endsAt: toIso(access.endsAt) })),
        }
      : null,
    canReply: row.canReply,
    actions: row.actions,
  };
}

/** Does something to a ticket once, and returns the ticket as it is now. */
function change(
  session: Session,
  { id, key, kind, body }: { readonly id: string; readonly key: string; readonly kind: string; readonly body: unknown },
  work: (transaction: Transaction<PersonTables>) => Promise<unknown>,
): Promise<ManagedTicket> {
  return asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind, key, body: [id, body] }, async () => {
      await work(transaction);
      return id;
    });
    return findTicket(transaction, id);
  });
}

export function actOnTicket(session: Session, id: string, body: z.infer<typeof ticketActionRequestSchema>, key: string): Promise<ManagedTicket> {
  return change(session, { id, key, kind: "tickets.act", body }, (transaction) =>
    sql`select app.act_on_ticket(${id}, ${body.action}, ${body.version})`.execute(transaction),
  );
}

/** A reply tells the student that there is one. A note is only for staff. */
export async function answerTicket(
  session: Session,
  id: string,
  body: z.infer<typeof staffMessageRequestSchema>,
  key: string,
): Promise<ManagedTicket> {
  const ticket = await change(session, { id, key, kind: "tickets.answer", body }, (transaction) =>
    sql`select app.answer_ticket(${id}, ${body.kind}, ${body.message})`.execute(transaction),
  );
  if (body.kind === "reply") afterReply("jobs.failed", wakeJobs);
  return ticket;
}

/** Every look is recorded, so this one is never answered from an earlier request. */
export function seeParentContact(session: Session, id: string): Promise<ParentContactView> {
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ contact: ParentContactView }>`select app.see_parent_contact(${id}, ${requestId()}) as contact`.execute(transaction);
    const { contact } = rows[0]!;
    return contact.state === "tooNew" ? { ...contact, usableFrom: toIso(contact.usableFrom) } : contact;
  });
}

/** Saves a private note about the call, and tells the student by email that it took place. */
export async function saveParentCall(session: Session, id: string, summary: string, key: string): Promise<ManagedTicket> {
  const ticket = await change(session, { id, key, kind: "tickets.parentCall", body: summary }, (transaction) =>
    sql`select app.save_parent_call(${id}, ${summary}, ${requestId()})`.execute(transaction),
  );
  afterReply("jobs.failed", wakeJobs);
  return ticket;
}
