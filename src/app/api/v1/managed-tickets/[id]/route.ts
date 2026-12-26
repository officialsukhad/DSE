import type { ManagedTicket } from "@/contracts/tickets";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readManagedTicket } from "@/server/support/managed-tickets";

/** One ticket. Only whoever has taken it also sees the student, their order and their courses. */
export const GET = apiRoute("GET /api/v1/managed-tickets/[id]", async (request) => {
  const session = await requirePermission(request, "ticket.view");
  return reply((await readManagedTicket(session, pathId(request))) satisfies ManagedTicket, { session });
});
