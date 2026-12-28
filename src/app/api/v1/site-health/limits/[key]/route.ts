import { limitRequestSchema, type Measure } from "@/contracts/monitoring";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveLimit } from "@/server/monitoring/health";

export const PUT = apiRoute("PUT /api/v1/site-health/limits/[key]", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const body = await readBody(request, limitRequestSchema);
  return reply((await saveLimit(session, pathPart(request), body)) satisfies Measure, { session });
});
