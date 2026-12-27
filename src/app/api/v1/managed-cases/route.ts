import { casesOverviewQuerySchema, type casesOverviewResponseSchema } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listTicketCases } from "@/server/support/cases";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-cases", async (request) => {
  const session = await requirePermission(request, "ticket.view");
  const query = readQuery(request, casesOverviewQuerySchema);
  return reply((await listTicketCases(session, query)) satisfies z.infer<typeof casesOverviewResponseSchema>, { session });
});
