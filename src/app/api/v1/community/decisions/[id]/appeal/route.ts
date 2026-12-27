import { appealRequestSchema, type Decision } from "@/contracts/community";
import { appealDecision } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/community/decisions/[id]/appeal", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, appealRequestSchema);
  return reply((await appealDecision(session, pathId(request, 1), body.message)) satisfies Decision, { session });
});
