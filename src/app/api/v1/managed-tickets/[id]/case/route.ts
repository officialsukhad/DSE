import type { TicketCase } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readTicketCase } from "@/server/support/cases";

export const GET = apiRoute("GET /api/v1/managed-tickets/[id]/case", async (request) => {
  const session = await requirePermission(request, "ticket.view");
  return reply((await readTicketCase(session, pathId(request, 1))) satisfies TicketCase, { session });
});
