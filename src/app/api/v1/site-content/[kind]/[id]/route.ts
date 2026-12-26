import type { ContentItem, ContentKind } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathId, pathPart } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { readContentItem, requireContentAccess } from "@/server/publishing/site-content";

/** One item, with its whole text. */
export const GET = apiRoute("GET /api/v1/site-content/[kind]/[id]", async (request) => {
  const { session, kind } = await requireContentAccess(request, pathPart(request, 1));
  return reply((await readContentItem(session, kind, pathId(request))) satisfies ContentItem<ContentKind>, { session });
});
