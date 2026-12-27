import type { integrationsResponseSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listIntegrations } from "@/server/operations/integrations";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/integrations", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  return reply((await listIntegrations(session)) satisfies z.infer<typeof integrationsResponseSchema>, { session });
});
