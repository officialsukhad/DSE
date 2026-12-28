import { type Alert, alertDrillRequestSchema } from "@/contracts/monitoring";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { rehearseAlert } from "@/server/monitoring/health";

export const POST = apiRoute("POST /api/v1/alerts/drill", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, alertDrillRequestSchema);
  return reply((await rehearseAlert(session, body.measure, key)) satisfies Alert, { status: 201, session });
});
