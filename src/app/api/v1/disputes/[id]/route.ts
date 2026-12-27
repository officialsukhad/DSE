import type { Dispute } from "@/contracts/finance";
import { readDispute } from "@/server/finance/disputes";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/disputes/[id]", async (request) => {
  const session = await requirePermission(request, "dispute.manage");
  return reply((await readDispute(session, pathId(request))) satisfies Dispute, { session });
});
