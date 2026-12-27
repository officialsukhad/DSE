import { emailDeliveriesQuerySchema, type emailDeliveriesResponseSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listEmailDeliveries } from "@/server/operations/preferences";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/email-deliveries", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const query = readQuery(request, emailDeliveriesQuerySchema);
  return reply((await listEmailDeliveries(session, query)) satisfies z.infer<typeof emailDeliveriesResponseSchema>, { session });
});
