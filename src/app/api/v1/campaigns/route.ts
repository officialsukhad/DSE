import { campaignsQuerySchema, createCampaignRequestSchema, type Campaign, type campaignsResponseSchema } from "@/contracts/campaigns";
import { createCampaign, listCampaigns } from "@/server/campaigns/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/campaigns", async (request) => {
  const session = await requirePermission(request, "campaign.manage");
  const query = readQuery(request, campaignsQuerySchema);
  return reply((await listCampaigns(session, query)) satisfies z.infer<typeof campaignsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/campaigns", async (request) => {
  const session = await requirePermission(request, "campaign.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createCampaignRequestSchema);
  return reply((await createCampaign(session, body, key)) satisfies Campaign, { status: 201, session });
});
