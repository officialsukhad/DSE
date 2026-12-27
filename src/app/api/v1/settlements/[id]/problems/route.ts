import { pageQuerySchema } from "@/contracts/api";
import type { settlementProblemsResponseSchema } from "@/contracts/finance";
import { listProblems } from "@/server/finance/settlements";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/settlements/[id]/problems", async (request) => {
  const session = await requirePermission(request, "settlement.manage");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listProblems(session, pathId(request, 1), query)) satisfies z.infer<typeof settlementProblemsResponseSchema>, { session });
});
