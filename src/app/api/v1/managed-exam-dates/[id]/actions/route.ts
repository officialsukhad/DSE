import { releaseActionRequestSchema, type ExamRelease } from "@/contracts/planner";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnExamRelease } from "@/server/planning/releases";

export const POST = apiRoute("POST /api/v1/managed-exam-dates/[id]/actions", async (request) => {
  const session = await requirePermission(request, "referenceData.edit", "referenceData.publish");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, releaseActionRequestSchema);
  return reply((await actOnExamRelease(session, pathId(request, 1), body, key)) satisfies ExamRelease, { session });
});
