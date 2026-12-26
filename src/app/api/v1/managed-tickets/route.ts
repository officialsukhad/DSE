import type { z } from "zod";
import { managedTicketsQuerySchema, type managedTicketsResponseSchema } from "@/contracts/tickets";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { limitUses } from "@/server/limits/attempts";
import { staffSearches } from "@/server/limits/limits";
import { listManagedTickets } from "@/server/support/managed-tickets";

/** The one that has waited longest comes first. Nothing here says whose a ticket is. */
export const GET = apiRoute("GET /api/v1/managed-tickets", async (request) => {
  const session = await requirePermission(request, "ticket.view");
  const query = readQuery(request, managedTicketsQuerySchema);
  const list = () => listManagedTickets(session, query);
  const page = query.q ? await limitUses(staffSearches(session.personId), list) : await list();
  return reply(page satisfies z.infer<typeof managedTicketsResponseSchema>, { session });
});
