import { ticketMessageRequestSchema, type Ticket } from "@/contracts/tickets";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { ticketMessages } from "@/server/limits/limits";
import { writeInTicket } from "@/server/support/tickets";

/** Writes to support. A closed ticket opens again. */
export const POST = apiRoute("POST /api/v1/tickets/[id]/messages", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const id = pathId(request, 1);
  const { message } = await readBody(request, ticketMessageRequestSchema);
  const ticket = await limitUses(ticketMessages(session.personId), () => writeInTicket(session, id, message, key));
  return reply(ticket satisfies Ticket, { session });
});
