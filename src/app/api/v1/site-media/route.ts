import { addSiteMediaRequestSchema, siteMediaQuerySchema, type SiteMedia, type siteMediaResponseSchema } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { addMedia, listMedia } from "@/server/operations/media";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/site-media", async (request) => {
  const session = await requirePermission(request, "media.manage", "role.grant", "campaign.manage");
  const query = readQuery(request, siteMediaQuerySchema);
  return reply((await listMedia(session, query)) satisfies z.infer<typeof siteMediaResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/site-media", async (request) => {
  const session = await requirePermission(request, "media.manage", "role.grant");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, addSiteMediaRequestSchema);
  return reply((await addMedia(session, body, key)) satisfies SiteMedia, { status: 201, session });
});
