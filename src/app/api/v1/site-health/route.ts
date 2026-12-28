import type { SiteHealth } from "@/contracts/monitoring";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readHealth } from "@/server/monitoring/health";

export const GET = apiRoute("GET /api/v1/site-health", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  return reply((await readHealth(session)) satisfies SiteHealth, { session });
});
