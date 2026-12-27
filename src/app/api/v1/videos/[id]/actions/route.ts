import { videoActionRequestSchema, type ManagedVideo } from "@/contracts/materials";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readIdempotencyKey } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import { actOnVideo } from "@/server/videos/videos";

export const POST = apiRoute("POST /api/v1/videos/[id]/actions", async (request) => {
  const session = await requirePermission(request, "video.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, videoActionRequestSchema);
  return reply((await actOnVideo(session, pathId(request, 1), body, key)) satisfies ManagedVideo, { session });
});
