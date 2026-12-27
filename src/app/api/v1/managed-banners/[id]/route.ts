import { saveBannerRequestSchema, type ManagedBanner } from "@/contracts/campaigns";
import { saveBanner } from "@/server/campaigns/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/managed-banners/[id]", async (request) => {
  const session = await requirePermission(request, "banner.manage");
  const body = await readBody(request, saveBannerRequestSchema);
  return reply((await saveBanner(session, pathId(request), body)) satisfies ManagedBanner, { session });
});
