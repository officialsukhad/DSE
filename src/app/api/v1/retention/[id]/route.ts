import { retentionDecisionRequestSchema } from "@/contracts/requests";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { decideRetention } from "@/server/operations/personal-data";

export const POST = apiRoute("POST /api/v1/retention/[id]", async (request) => {
  const session = await requirePermission(request, "dataRequest.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, retentionDecisionRequestSchema);
  await decideRetention(session, pathId(request), body, key);
  return reply(null, { session });
});
