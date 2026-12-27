import { planProposalRequestSchema, type PlanProposal } from "@/contracts/planner";
import { requireStudent } from "@/server/catalogue/saved-courses";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { createProposal } from "@/server/planning/plan";

export const POST = apiRoute("POST /api/v1/study-plan/proposals", async (request) => {
  const session = await requireStudent(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, planProposalRequestSchema);
  return reply((await createProposal(session, body, key)) satisfies PlanProposal, { status: 201, session });
});
