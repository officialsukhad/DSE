import { saveJupasReleaseRequestSchema, type JupasRelease } from "@/contracts/jupas";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readJupasRelease, saveJupasRelease } from "@/server/planning/releases";

export const GET = apiRoute("GET /api/v1/managed-jupas/[id]", async (request) => {
  const session = await requirePermission(request, "referenceData.edit", "referenceData.publish");
  return reply((await readJupasRelease(session, pathId(request))) satisfies JupasRelease, { session });
});

export const PUT = apiRoute("PUT /api/v1/managed-jupas/[id]", async (request) => {
  const session = await requirePermission(request, "referenceData.edit");
  const body = await readBody(request, saveJupasReleaseRequestSchema);
  return reply((await saveJupasRelease(session, pathId(request), body)) satisfies JupasRelease, { session });
});
