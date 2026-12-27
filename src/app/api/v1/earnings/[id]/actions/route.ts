import { earningActionRequestSchema, type Earning } from "@/contracts/finance";
import { actOnEarning } from "@/server/finance/earnings";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/earnings/[id]/actions", async (request) => {
  const session = await requirePermission(request, "earning.approve");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, earningActionRequestSchema);
  return reply((await actOnEarning(session, pathId(request, 1), body, key)) satisfies Earning, { session });
});
