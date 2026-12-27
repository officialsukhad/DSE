import type { JupasRelease, jupasReleasesResponseSchema } from "@/contracts/jupas";
import { createReleaseRequestSchema, releasesQuerySchema } from "@/contracts/planner";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { createJupasRelease, listJupasReleases } from "@/server/planning/releases";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-jupas", async (request) => {
  const session = await requirePermission(request, "referenceData.edit", "referenceData.publish");
  const query = readQuery(request, releasesQuerySchema);
  return reply((await listJupasReleases(session, query)) satisfies z.infer<typeof jupasReleasesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-jupas", async (request) => {
  const session = await requirePermission(request, "referenceData.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createReleaseRequestSchema);
  return reply((await createJupasRelease(session, body, key)) satisfies JupasRelease, { status: 201, session });
});
