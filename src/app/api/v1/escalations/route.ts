import { escalationsQuerySchema, type escalationsResponseSchema } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { listEscalations, requireAsked } from "@/server/support/cases";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/escalations", async (request) => {
  const session = await requireAsked(request);
  const query = readQuery(request, escalationsQuerySchema);
  return reply((await listEscalations(session, query)) satisfies z.infer<typeof escalationsResponseSchema>, { session });
});
