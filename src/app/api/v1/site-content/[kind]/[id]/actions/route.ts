import { contentActionRequestSchema, type ContentItem, type ContentKind } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathId, pathPart } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { actOnContent, requireContentAccess } from "@/server/publishing/site-content";

/** Publishes, withdraws, restores and archives an item. */
export const POST = apiRoute("POST /api/v1/site-content/[kind]/[id]/actions", async (request) => {
  const { session, kind } = await requireContentAccess(request, pathPart(request, 2));
  const key = readIdempotencyKey(request);
  const item = await actOnContent(session, kind, pathId(request, 1), await readBody(request, contentActionRequestSchema), key);
  return reply(item satisfies ContentItem<ContentKind>, { session });
});
