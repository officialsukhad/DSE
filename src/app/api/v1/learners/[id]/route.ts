import type { Learner } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readLearner } from "@/server/operations/learners";

export const GET = apiRoute("GET /api/v1/learners/[id]", async (request) => {
  const session = await requirePermission(request, "learner.view");
  return reply((await readLearner(session, pathId(request))) satisfies Learner, { session });
});
