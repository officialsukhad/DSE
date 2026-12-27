import type { Settlement } from "@/contracts/finance";
import { readSettlement } from "@/server/finance/settlements";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/settlements/[id]", async (request) => {
  const session = await requirePermission(request, "settlement.manage");
  return reply((await readSettlement(session, pathId(request))) satisfies Settlement, { session });
});
