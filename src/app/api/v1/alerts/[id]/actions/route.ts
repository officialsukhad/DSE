import { type Alert, alertActionRequestSchema } from "@/contracts/monitoring";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnAlert } from "@/server/monitoring/health";

export const POST = apiRoute("POST /api/v1/alerts/[id]/actions", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, alertActionRequestSchema);
  return reply((await actOnAlert(session, pathId(request, 1), body, key)) satisfies Alert, { session });
});
