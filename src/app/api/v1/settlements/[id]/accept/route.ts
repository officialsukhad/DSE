import { acceptSettlementRequestSchema, type Settlement } from "@/contracts/finance";
import { acceptSettlement } from "@/server/finance/settlements";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/settlements/[id]/accept", async (request) => {
  const session = await requirePermission(request, "settlement.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, acceptSettlementRequestSchema);
  return reply((await acceptSettlement(session, pathId(request, 1), body, key)) satisfies Settlement, { session });
});
