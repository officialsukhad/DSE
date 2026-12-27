import { campaignActionRequestSchema, type Campaign } from "@/contracts/campaigns";
import { actOnCampaign } from "@/server/campaigns/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";

export const POST = apiRoute("POST /api/v1/campaigns/[id]/actions", async (request) => {
  const session = await requirePermission(request, "campaign.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, campaignActionRequestSchema);
  return reply((await actOnCampaign(session, pathId(request, 1), body, key)) satisfies Campaign, { session });
});
