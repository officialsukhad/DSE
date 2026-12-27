import type { JupasRelease } from "@/contracts/jupas";
import { releaseActionRequestSchema } from "@/contracts/planner";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnJupasRelease } from "@/server/planning/releases";

export const POST = apiRoute("POST /api/v1/managed-jupas/[id]/actions", async (request) => {
  const session = await requirePermission(request, "referenceData.edit", "referenceData.publish");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, releaseActionRequestSchema);
  return reply((await actOnJupasRelease(session, pathId(request, 1), body, key)) satisfies JupasRelease, { session });
});
