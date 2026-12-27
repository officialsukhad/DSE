import type { Analytics } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { analytics, analyticsRangeSchema } from "@/server/operations/analytics";

export const GET = apiRoute("GET /api/v1/analytics", async (request) => {
  const session = await requirePermission(request, "analytics.view");
  const query = readQuery(request, analyticsRangeSchema);
  return reply((await analytics(session, query)) satisfies Analytics, { session });
});
