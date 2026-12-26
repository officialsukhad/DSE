import type { z } from "zod";
import { pageQuerySchema } from "@/contracts/api";
import { openTicketRequestSchema, type Ticket, type ticketsResponseSchema } from "@/contracts/tickets";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { ticketsOpened } from "@/server/limits/limits";
import { listTickets, openTicket } from "@/server/support/tickets";

/** The student's own tickets, last changed first. */
export const GET = apiRoute("GET /api/v1/tickets", async (request) => {
  const session = await requireStudent(request);
  const query = readQuery(request, pageQuerySchema);
  return reply((await listTickets(session, query)) satisfies z.infer<typeof ticketsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/tickets", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, openTicketRequestSchema);
  const ticket = await limitUses(ticketsOpened(session.personId), () => openTicket(session, body, key));
  return reply(ticket satisfies Ticket, { status: 201, session });
});
