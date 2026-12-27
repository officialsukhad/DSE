import { reportPostRequestSchema } from "@/contracts/community";
import { reportPost } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/community/posts/[id]/reports", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, reportPostRequestSchema);
  await reportPost(session, pathId(request, 1), body);
  return reply(null, { session });
});
