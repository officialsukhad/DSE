import { parentCallRequestSchema, type ManagedTicket } from "@/contracts/tickets";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveParentCall } from "@/server/support/managed-tickets";

/** Keeps a private note of a call with the parent. The student hears that it took place. */
export const POST = apiRoute("POST /api/v1/managed-tickets/[id]/parent-calls", async (request) => {
  const session = await requirePermission(request, "ticket.reply");
  const key = readIdempotencyKey(request);
  const { summary } = await readBody(request, parentCallRequestSchema);
  const ticket = await saveParentCall(session, pathId(request, 1), summary, key);
  return reply(ticket satisfies ManagedTicket, { session });
});
