import type { z } from "zod";
import { bannersQuerySchema, type bannersResponseSchema } from "@/contracts/campaigns";
import { showBanners } from "@/server/campaigns/campaigns";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { findSession } from "@/server/identity/session";

/** For anyone. What it says depends on who asks, so it is never kept in a cache. */
export const GET = apiRoute("GET /api/v1/banners", async (request) => {
  const query = readQuery(request, bannersQuerySchema);
  const session = await findSession(request.headers, { renew: true });
  return reply((await showBanners(session, query)) satisfies z.infer<typeof bannersResponseSchema>, { session });
});
