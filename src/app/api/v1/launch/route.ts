import type { Launch } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readLaunch } from "@/server/launch/launch";

export const GET = apiRoute("GET /api/v1/launch", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  return reply((await readLaunch(session)) satisfies Launch, { session });
});
