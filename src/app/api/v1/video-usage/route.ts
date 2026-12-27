import type { VideoUsage } from "@/contracts/operations";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readVideoUsage, videoUsageQuerySchema } from "@/server/operations/courses";

export const GET = apiRoute("GET /api/v1/video-usage", async (request) => {
  const session = await requirePermission(request, "integration.manage");
  const query = readQuery(request, videoUsageQuerySchema);
  return reply((await readVideoUsage(session, query)) satisfies VideoUsage, { session });
});
