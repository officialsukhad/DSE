import { ticketActionRequestSchema, type ManagedTicket } from "@/contracts/tickets";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnTicket } from "@/server/support/managed-tickets";

/** Takes, releases, closes or opens again. The database decides whether this person may. */
export const POST = apiRoute("POST /api/v1/managed-tickets/[id]/actions", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  const key = readIdempotencyKey(request);
  const ticket = await actOnTicket(session, pathId(request, 1), await readBody(request, ticketActionRequestSchema), key);
  return reply(ticket satisfies ManagedTicket, { session });
});
