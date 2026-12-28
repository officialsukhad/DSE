import { alertsQuerySchema, type alertsResponseSchema } from "@/contracts/monitoring";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listAlerts } from "@/server/monitoring/health";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/alerts", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const query = readQuery(request, alertsQuerySchema);
  return reply((await listAlerts(session, query)) satisfies z.infer<typeof alertsResponseSchema>, { session });
});
