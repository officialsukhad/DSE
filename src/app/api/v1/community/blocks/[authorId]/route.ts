import { blockRequestSchema } from "@/contracts/community";
import { saveBlock } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathPart } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/community/blocks/[authorId]", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, blockRequestSchema);
  await saveBlock(session, pathPart(request), body.isBlocked);
  return reply(null, { session });
});
