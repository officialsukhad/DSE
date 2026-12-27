import { helpfulRequestSchema } from "@/contracts/community";
import { saveHelpful } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/community/posts/[id]/helpful", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, helpfulRequestSchema);
  await saveHelpful(session, pathId(request, 1), body.isHelpful);
  return reply(null, { session });
});
