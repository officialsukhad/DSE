import { saveExamReleaseRequestSchema, type ExamRelease } from "@/contracts/planner";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readExamRelease, saveExamRelease } from "@/server/planning/releases";

export const GET = apiRoute("GET /api/v1/managed-exam-dates/[id]", async (request) => {
  const session = await requirePermission(request, "referenceData.edit", "referenceData.publish");
  return reply((await readExamRelease(session, pathId(request))) satisfies ExamRelease, { session });
});

export const PUT = apiRoute("PUT /api/v1/managed-exam-dates/[id]", async (request) => {
  const session = await requirePermission(request, "referenceData.edit");
  const body = await readBody(request, saveExamReleaseRequestSchema);
  return reply((await saveExamRelease(session, pathId(request), body)) satisfies ExamRelease, { session });
});
