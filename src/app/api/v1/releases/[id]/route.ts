import type { ReleaseRecord } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { readRelease } from "@/server/launch/launch";

export const GET = apiRoute("GET /api/v1/releases/[id]", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  return reply((await readRelease(session, pathId(request))) satisfies ReleaseRecord, { session });
});
