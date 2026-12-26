import { staffMessageRequestSchema, type ManagedTicket } from "@/contracts/tickets";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { answerTicket } from "@/server/support/managed-tickets";

/** A reply to the student, or a private note. Only for whoever has taken the ticket. */
export const POST = apiRoute("POST /api/v1/managed-tickets/[id]/messages", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  const key = readIdempotencyKey(request);
  const ticket = await answerTicket(session, pathId(request, 1), await readBody(request, staffMessageRequestSchema), key);
  return reply(ticket satisfies ManagedTicket, { session });
});
