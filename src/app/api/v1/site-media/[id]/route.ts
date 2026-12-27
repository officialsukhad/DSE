import { saveSiteMediaRequestSchema, type SiteMedia } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { saveMedia } from "@/server/operations/media";

export const PUT = apiRoute("PUT /api/v1/site-media/[id]", async (request) => {
  const session = await requirePermission(request, "media.manage", "role.grant");
  const body = await readBody(request, saveSiteMediaRequestSchema);
  return reply((await saveMedia(session, pathId(request), body)) satisfies SiteMedia, { session });
});
