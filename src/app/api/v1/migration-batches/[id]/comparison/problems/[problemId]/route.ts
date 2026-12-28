import { explainComparisonRequestSchema, type ComparisonProblem } from "@/contracts/migration";
import { explainProblem } from "@/server/former-shop/migration";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/migration-batches/[id]/comparison/problems/[problemId]", async (request) => {
  const session = await requirePermission(request, "migration.run");
  const body = await readBody(request, explainComparisonRequestSchema);
  return reply((await explainProblem(session, pathId(request, 3), pathId(request), body)) satisfies ComparisonProblem, { session });
});
