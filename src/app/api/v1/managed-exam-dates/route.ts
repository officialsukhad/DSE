import { createReleaseRequestSchema, releasesQuerySchema, type ExamRelease, type examReleasesResponseSchema } from "@/contracts/planner";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { createExamRelease, listExamReleases } from "@/server/planning/releases";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-exam-dates", async (request) => {
  const session = await requirePermission(request, "referenceData.edit", "referenceData.publish");
  const query = readQuery(request, releasesQuerySchema);
  return reply((await listExamReleases(session, query)) satisfies z.infer<typeof examReleasesResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-exam-dates", async (request) => {
  const session = await requirePermission(request, "referenceData.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createReleaseRequestSchema);
  return reply((await createExamRelease(session, body, key)) satisfies ExamRelease, { status: 201, session });
});
