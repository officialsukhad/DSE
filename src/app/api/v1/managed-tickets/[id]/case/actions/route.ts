import { ticketCaseActionRequestSchema, type TicketCase } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnTicketCase } from "@/server/support/cases";

export const POST = apiRoute("POST /api/v1/managed-tickets/[id]/case/actions", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, ticketCaseActionRequestSchema);
  return reply((await actOnTicketCase(session, pathId(request, 2), body, key)) satisfies TicketCase, { session });
});
