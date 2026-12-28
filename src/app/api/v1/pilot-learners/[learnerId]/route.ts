import type { PilotLearner } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { addLearner, removeLearner } from "@/server/launch/launch";

export const PUT = apiRoute("PUT /api/v1/pilot-learners/[learnerId]", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  return reply((await addLearner(session, pathId(request))) satisfies PilotLearner, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/pilot-learners/[learnerId]", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  await removeLearner(session, pathId(request));
  return reply(null, { session });
});
