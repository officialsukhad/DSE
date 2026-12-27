import { answerEscalationRequestSchema, type Escalation } from "@/contracts/support-desk";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { answerEscalation, requireAsked } from "@/server/support/cases";

export const POST = apiRoute("POST /api/v1/escalations/[id]/answer", async (request) => {
  const session = await requireAsked(request);
  const key = readIdempotencyKey(request);
  const body = await readBody(request, answerEscalationRequestSchema);
  return reply((await answerEscalation(session, pathId(request, 1), body, key)) satisfies Escalation, { session });
});
