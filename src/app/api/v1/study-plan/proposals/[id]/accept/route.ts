import { acceptProposalRequestSchema, type StudyPlan } from "@/contracts/planner";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { acceptProposal } from "@/server/planning/plan";

export const POST = apiRoute("POST /api/v1/study-plan/proposals/[id]/accept", async (request) => {
  const session = await requireStudent(request);
  const body = await readBody(request, acceptProposalRequestSchema);
  return reply((await acceptProposal(session, pathId(request, 1), body.version)) satisfies StudyPlan, { session });
});
