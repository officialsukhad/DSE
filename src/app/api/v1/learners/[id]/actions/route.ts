import { learnerActionRequestSchema, type Learner } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnLearner } from "@/server/operations/learners";

export const POST = apiRoute("POST /api/v1/learners/[id]/actions", async (request) => {
  const session = await requirePermission(request, "role.grant");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, learnerActionRequestSchema);
  return reply((await actOnLearner(session, pathId(request, 1), body, key)) satisfies Learner, { session });
});
