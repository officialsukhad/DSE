import { type Release, reviewReleaseRequestSchema } from "@/contracts/launch";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { reviewRelease } from "@/server/launch/launch";

export const POST = apiRoute("POST /api/v1/releases/[id]/reviews", async (request) => {
  const session = await requirePermission(request, "setting.edit");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, reviewReleaseRequestSchema);
  return reply((await reviewRelease(session, pathId(request, 1), body, key)) satisfies Release, { session });
});
