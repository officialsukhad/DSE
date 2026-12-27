import { saveCampaignRequestSchema, type Campaign } from "@/contracts/campaigns";
import { readCampaign, saveCampaign } from "@/server/campaigns/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const GET = apiRoute("GET /api/v1/campaigns/[id]", async (request) => {
  const session = await requirePermission(request, "campaign.manage");
  return reply((await readCampaign(session, pathId(request))) satisfies Campaign, { session });
});

export const PUT = apiRoute("PUT /api/v1/campaigns/[id]", async (request) => {
  const session = await requirePermission(request, "campaign.manage");
  const body = await readBody(request, saveCampaignRequestSchema);
  return reply((await saveCampaign(session, pathId(request), body)) satisfies Campaign, { session });
});
