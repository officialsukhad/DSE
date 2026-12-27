import { ticketFromChatRequestSchema } from "@/contracts/assistant";
import type { Ticket } from "@/contracts/tickets";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { limitUses } from "@/server/limits/attempts";
import { ticketsOpened } from "@/server/limits/limits";
import { openTicketFromChat } from "@/server/support/tickets";

export const POST = apiRoute("POST /api/v1/help-chats/ticket", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, ticketFromChatRequestSchema);
  const ticket = await limitUses(ticketsOpened(session.personId), () => openTicketFromChat(session, body, key));
  return reply(ticket satisfies Ticket, { status: 201, session });
});
