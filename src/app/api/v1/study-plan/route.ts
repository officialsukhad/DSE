import { savePlanRequestSchema, type StudyPlan } from "@/contracts/planner";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { readStudyPlan, saveStudyPlan } from "@/server/planning/plan";

export const GET = apiRoute("GET /api/v1/study-plan", async (request) => {
  const session = await requireStudent(request);
  return reply((await readStudyPlan(session)) satisfies StudyPlan, { session });
});

export const PUT = apiRoute("PUT /api/v1/study-plan", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, savePlanRequestSchema);
  return reply((await saveStudyPlan(session, body)) satisfies StudyPlan, { session });
});
