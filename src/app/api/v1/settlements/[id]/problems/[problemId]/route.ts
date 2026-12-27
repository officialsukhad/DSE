import { explainProblemRequestSchema, type SettlementProblem } from "@/contracts/finance";
import { explainProblem } from "@/server/finance/settlements";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/settlements/[id]/problems/[problemId]", async (request) => {
  const session = await requirePermission(request, "settlement.manage");
  const body = await readBody(request, explainProblemRequestSchema);
  return reply((await explainProblem(session, pathId(request, 2), pathId(request), body)) satisfies SettlementProblem, { session });
});
