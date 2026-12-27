import { acceptAnswerRequestSchema, type Thread } from "@/contracts/community";
import { acceptAnswer } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/community/threads/[id]/answer", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, acceptAnswerRequestSchema);
  return reply((await acceptAnswer(session, pathId(request, 1), body)) satisfies Thread, { session });
});
