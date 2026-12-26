import { saveContentRequestSchema, type ContentItem, type ContentKind } from "@/contracts/publishing";
import { apiRoute } from "@/server/http/api-route";
import { pathId, pathPart } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { draftBytes } from "@/server/publishing/draft-size";
import { requireContentAccess, saveContentDraft } from "@/server/publishing/site-content";

/** Saves the whole draft of an item, starting one from the live version if there is none. */
export const PUT = apiRoute("PUT /api/v1/site-content/[kind]/[id]/draft", async (request) => {
  const { session, kind } = await requireContentAccess(request, pathPart(request, 2));
  const id = pathId(request, 1);
  const body = await readBody(request, saveContentRequestSchema(kind), { maximumBytes: draftBytes });
  return reply((await saveContentDraft(session, kind, id, body)) satisfies ContentItem<ContentKind>, { session });
});
