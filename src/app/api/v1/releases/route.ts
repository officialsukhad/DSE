import { pageQuerySchema } from "@/contracts/api";
import type { releasesResponseSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { listReleases } from "@/server/launch/launch";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/releases", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listReleases(session, query)) satisfies z.infer<typeof releasesResponseSchema>, { session });
});
