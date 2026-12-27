import { createBannerRequestSchema, managedBannersQuerySchema, type ManagedBanner, type managedBannersResponseSchema } from "@/contracts/campaigns";
import { createBanner, listManagedBanners } from "@/server/campaigns/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-banners", async (request) => {
  const session = await requirePermission(request, "banner.manage");
  const query = readQuery(request, managedBannersQuerySchema);
  return reply((await listManagedBanners(session, query)) satisfies z.infer<typeof managedBannersResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-banners", async (request) => {
  const session = await requirePermission(request, "banner.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createBannerRequestSchema);
  return reply((await createBanner(session, body, key)) satisfies ManagedBanner, { status: 201, session });
});
