import "server-only";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import type { openTicketRequestSchema, Ticket, TicketSummary, ticketsResponseSchema } from "../../contracts/tickets";
import { toIso } from "../commerce/orders";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import { once } from "../publishing/once";

/** A student's own tickets. The views they are read from hold no private note, so no reply here can. */

export type SummaryRow = Omit<TicketSummary, "createdAt" | "updatedAt"> & { readonly createdAt: Date; readonly updatedAt: Date };

export const toSummary = ({ id, number, subject, topic, state, createdAt, updatedAt }: SummaryRow): TicketSummary => ({
  id,
  number,
  subject,
  topic,
  state,
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
});

/** Last changed first. */
export function listTickets(
  session: Session,
  { cursor, limit }: z.infer<typeof pageQuerySchema>,
): Promise<z.infer<typeof ticketsResponseSchema>> {
  const cursors = pageCursors("tickets");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<SummaryRow>`
      select * from app.my_tickets
      where ${after ? sql`(updated_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by updated_at desc, id desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ updatedAt, id }) => ({ value: updatedAt.getTime(), id }), toSummary);
  });
}

export const readTicket = (session: Session, id: string): Promise<Ticket> =>
  asSignedIn(session, (transaction) => findTicket(transaction, id));

async function findTicket(transaction: Transaction<PersonTables>, id: string): Promise<Ticket> {
  const { rows } = await sql<SummaryRow & Pick<Ticket, "messages"> & { orderId: string | null; orderNumber: string | null }>`
    select tickets.*, (
      select jsonb_agg(jsonb_build_object('id', id, 'at', sent_at, 'from', sender, 'text', body) order by position)
      from app.my_ticket_messages where ticket_id = tickets.id
    ) as messages
    from app.my_tickets tickets where id = ${id}
  `.execute(transaction);
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  return {
    ...toSummary(row),
    order: row.orderId && row.orderNumber ? { id: row.orderId, number: row.orderNumber } : null,
    messages: row.messages.map((message) => ({ ...message, at: toIso(message.at) })),
  };
}

export function openTicket(session: Session, request: z.infer<typeof openTicketRequestSchema>, key: string): Promise<Ticket> {
  const { topic, subject, message, orderId } = request;
  return asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "tickets.open", key, body: request }, async () => {
      const { rows } = await sql<{ id: string }>`select app.open_ticket(${orderId}, ${topic}, ${subject}, ${message}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findTicket(transaction, id);
  });
}

/** Writing in a closed ticket opens it again. */
export function writeInTicket(session: Session, id: string, message: string, key: string): Promise<Ticket> {
  return asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "tickets.write", key, body: [id, message] }, async () => {
      await sql`select app.write_ticket(${id}, ${message})`.execute(transaction);
      return id;
    });
    return findTicket(transaction, id);
  });
}

/** Closing one that is closed changes nothing. A repeated request does not close it again after the student wrote in it. */
export function closeTicket(session: Session, id: string, key: string): Promise<Ticket> {
  return asSignedIn(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "tickets.close", key, body: id }, async () => {
      await sql`select app.close_own_ticket(${id})`.execute(transaction);
      return id;
    });
    return findTicket(transaction, id);
  });
}
